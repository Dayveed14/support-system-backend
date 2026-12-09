import { withTransaction } from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { SLUG_RE, cleanBool, cleanEmail, cleanId, cleanString } from '../utils/validate.js';
import * as organizationModel from '../models/organization.model.js';
import * as departmentModel from '../models/department.model.js';
import * as categoryModel from '../models/category.model.js';
import * as priorityModel from '../models/priority.model.js';
import * as moduleModel from '../models/module.model.js';
import * as invitationService from './invitation.service.js';

// Every new organization starts with these; its admin can change them in Settings
const DEFAULT_DEPARTMENT = 'General Support';
const DEFAULT_CATEGORIES = ['General Enquiry', 'Technical Issue', 'Account & Access', 'Billing', 'Other'];
const DEFAULT_PRIORITIES = [
  { name: 'Low', level: 1, responseMinutes: 480, resolutionMinutes: 4320 },
  { name: 'Medium', level: 2, responseMinutes: 240, resolutionMinutes: 2880 },
  { name: 'High', level: 3, responseMinutes: 60, resolutionMinutes: 1440 },
  { name: 'Critical', level: 4, responseMinutes: 15, resolutionMinutes: 240 },
];
const RESERVED_SLUGS = new Set(['www', 'api', 'app', 'admin', 'platform', 'mail', 'support', 'status']);

export async function seedDefaults(orgId, connection) {
  const departmentId = await departmentModel.create(orgId, { name: DEFAULT_DEPARTMENT }, connection);
  for (const name of DEFAULT_CATEGORIES) await categoryModel.create(orgId, { name, departmentId }, connection);
  for (const priority of DEFAULT_PRIORITIES) await priorityModel.create(orgId, priority, connection);
}

export const listOrganizations = () => organizationModel.listAll();
export const listModuleCatalog = () => moduleModel.listCatalog();

export async function getOrganization(id) {
  const orgId = cleanId(id, 'organization');
  const organization = await organizationModel.findById(orgId);
  if (!organization) throw new ApiError(404, 'Organization not found.');
  return { organization, modules: await moduleModel.listEnabledKeys(orgId), catalog: await moduleModel.listCatalog() };
}

/**
 * Platform onboarding: creates the organization with default settings,
 * switches on the chosen modules and invites its first admin.
 */
export async function createOrganization({ name, slug, plan, adminEmail, modules = [] }, createdBy) {
  const cleanName = cleanString(name, 'Organization name', { min: 2, max: 150 });
  const cleanSlug = cleanString(slug, 'Slug', { max: 60 }).toLowerCase();
  if (!SLUG_RE.test(cleanSlug) || RESERVED_SLUGS.has(cleanSlug)) {
    throw new ApiError(400, 'Slug must be lowercase letters, numbers and hyphens (for example "uba" or "acme-ltd"), and not a reserved word.');
  }
  const cleanPlan = cleanString(plan, 'Plan', { max: 40, required: false }) || 'standard';
  const email = cleanEmail(adminEmail, 'Admin email');
  if (!Array.isArray(modules)) throw new ApiError(400, 'Modules must be a list.');
  const catalog = (await moduleModel.listCatalog()).map((m) => m.key);
  const unknown = modules.filter((key) => !catalog.includes(key));
  if (unknown.length) throw new ApiError(400, `Unknown modules: ${unknown.join(', ')}`);

  if (await organizationModel.findBySlug(cleanSlug)) throw new ApiError(409, 'That slug is already taken.');

  try {
    return await withTransaction(async (connection) => {
      const orgId = await organizationModel.create({ name: cleanName, slug: cleanSlug, plan: cleanPlan }, connection);
      await seedDefaults(orgId, connection);
      for (const key of modules) await moduleModel.setEnabled(orgId, key, true, connection);
      const invitation = await invitationService.createInvitation(orgId, { email, role: 'admin' }, createdBy, connection);
      const organization = await organizationModel.findById(orgId, connection);
      return { organization, modules, adminInvitation: invitation };
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'That slug is already taken.');
    throw error;
  }
}

export async function updateOrganization(id, { name, status, plan, allowSelfSignup }) {
  const orgId = cleanId(id, 'organization');
  if (!(await organizationModel.findById(orgId))) throw new ApiError(404, 'Organization not found.');
  const changes = {};
  if (name !== undefined) changes.name = cleanString(name, 'Organization name', { min: 2, max: 150 });
  if (plan !== undefined) changes.plan = cleanString(plan, 'Plan', { max: 40 });
  if (status !== undefined) {
    if (!['active', 'suspended'].includes(status)) throw new ApiError(400, 'Status must be active or suspended.');
    changes.status = status;
  }
  if (allowSelfSignup !== undefined) changes.allowSelfSignup = cleanBool(allowSelfSignup, 'allowSelfSignup');
  await organizationModel.update(orgId, changes);
  return organizationModel.findById(orgId);
}

export async function setModule(id, moduleKey, enabled) {
  const orgId = cleanId(id, 'organization');
  if (!(await organizationModel.findById(orgId))) throw new ApiError(404, 'Organization not found.');
  if (!(await moduleModel.exists(moduleKey))) throw new ApiError(404, 'Module not found.');
  await moduleModel.setEnabled(orgId, moduleKey, cleanBool(enabled, 'enabled'));
  return moduleModel.listEnabledKeys(orgId);
}

// Platform admin can re-issue the first-admin invite if the original link expired
export async function inviteAdmin(id, { email }, createdBy) {
  const orgId = cleanId(id, 'organization');
  if (!(await organizationModel.findById(orgId))) throw new ApiError(404, 'Organization not found.');
  return invitationService.createInvitation(orgId, { email, role: 'admin' }, createdBy);
}
