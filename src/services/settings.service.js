import ApiError from '../utils/ApiError.js';
import { COLOR_RE, cleanBool, cleanEmail, cleanId, cleanPositiveInt, cleanString } from '../utils/validate.js';
import * as organizationModel from '../models/organization.model.js';
import * as departmentModel from '../models/department.model.js';
import * as categoryModel from '../models/category.model.js';
import * as priorityModel from '../models/priority.model.js';
import * as moduleModel from '../models/module.model.js';

const duplicate = (error, what) => {
  if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, `A ${what} with that name already exists.`);
  throw error;
};

// What every signed-in member needs to raise and work tickets
export async function getOrgContext(orgId) {
  const [organization, modules, departments, categories, priorities] = await Promise.all([
    organizationModel.findById(orgId),
    moduleModel.listEnabledKeys(orgId),
    departmentModel.list(orgId, { activeOnly: true }),
    categoryModel.list(orgId, { activeOnly: true }),
    priorityModel.list(orgId, { activeOnly: true }),
  ]);
  return { organization, modules, departments, categories, priorities };
}

// Full lists, inactive included, for the Settings page
export async function getSettings(orgId) {
  const [organization, departments, categories, priorities] = await Promise.all([
    organizationModel.findById(orgId),
    departmentModel.list(orgId),
    categoryModel.list(orgId),
    priorityModel.list(orgId),
  ]);
  return { organization, departments, categories, priorities };
}

// --- Organization profile and branding (step 7) ---------------------------

export async function updateProfile(orgId, { name, supportEmail, allowSelfSignup, logoUrl, primaryColor }) {
  const changes = {};
  if (name !== undefined) changes.name = cleanString(name, 'Organization name', { min: 2, max: 150 });
  if (supportEmail !== undefined) changes.supportEmail = supportEmail ? cleanEmail(supportEmail, 'Support email') : null;
  if (allowSelfSignup !== undefined) changes.allowSelfSignup = cleanBool(allowSelfSignup, 'allowSelfSignup');
  if (logoUrl !== undefined) {
    if (logoUrl) {
      const url = cleanString(logoUrl, 'Logo URL', { max: 500 });
      let parsed;
      try { parsed = new URL(url); } catch { throw new ApiError(400, 'Logo URL must be a full https:// address.'); }
      if (parsed.protocol !== 'https:') throw new ApiError(400, 'Logo URL must start with https://');
      changes.logoUrl = parsed.toString();
    } else {
      changes.logoUrl = null;
    }
  }
  if (primaryColor !== undefined) {
    if (primaryColor && !COLOR_RE.test(primaryColor)) throw new ApiError(400, 'Brand colour must be a hex colour like #4f7cff.');
    changes.primaryColor = primaryColor ? primaryColor.toLowerCase() : null;
  }
  await organizationModel.update(orgId, changes);
  return organizationModel.findById(orgId);
}

// --- Departments ------------------------------------------------------------

export async function createDepartment(orgId, { name }) {
  try {
    const id = await departmentModel.create(orgId, { name: cleanString(name, 'Department name', { max: 100 }) });
    return departmentModel.findById(orgId, id);
  } catch (error) { return duplicate(error, 'department'); }
}

export async function updateDepartment(orgId, id, { name, isActive }) {
  const deptId = cleanId(id, 'department');
  if (!(await departmentModel.findById(orgId, deptId))) throw new ApiError(404, 'Department not found.');
  try {
    await departmentModel.update(orgId, deptId, {
      name: name === undefined ? undefined : cleanString(name, 'Department name', { max: 100 }),
      isActive: isActive === undefined ? undefined : cleanBool(isActive, 'isActive'),
    });
  } catch (error) { duplicate(error, 'department'); }
  return departmentModel.findById(orgId, deptId);
}

// --- Categories -------------------------------------------------------------

async function checkDepartment(orgId, departmentId) {
  const deptId = cleanId(departmentId, 'department', { required: false });
  if (deptId && !(await departmentModel.findById(orgId, deptId))) throw new ApiError(400, 'Choose a valid department.');
  return deptId;
}

export async function createCategory(orgId, { name, departmentId }) {
  const cleanName = cleanString(name, 'Category name', { max: 100 });
  const deptId = await checkDepartment(orgId, departmentId);
  try {
    const id = await categoryModel.create(orgId, { name: cleanName, departmentId: deptId });
    return categoryModel.findById(orgId, id);
  } catch (error) { return duplicate(error, 'category'); }
}

export async function updateCategory(orgId, id, { name, departmentId, isActive }) {
  const categoryId = cleanId(id, 'category');
  if (!(await categoryModel.findById(orgId, categoryId))) throw new ApiError(404, 'Category not found.');
  try {
    await categoryModel.update(orgId, categoryId, {
      name: name === undefined ? undefined : cleanString(name, 'Category name', { max: 100 }),
      departmentId: departmentId === undefined ? undefined : await checkDepartment(orgId, departmentId),
      isActive: isActive === undefined ? undefined : cleanBool(isActive, 'isActive'),
    });
  } catch (error) { duplicate(error, 'category'); }
  return categoryModel.findById(orgId, categoryId);
}

// --- Priorities (response/resolution minutes drive the SLA module) ---------

function cleanPriority({ name, level, responseMinutes, resolutionMinutes, isActive }, partial) {
  const out = {};
  if (!partial || name !== undefined) out.name = cleanString(name, 'Priority name', { max: 50 });
  if (!partial || level !== undefined) out.level = cleanPositiveInt(level, 'Level', { required: true, max: 10 });
  if (responseMinutes !== undefined) out.responseMinutes = cleanPositiveInt(responseMinutes, 'Response target (minutes)');
  if (resolutionMinutes !== undefined) out.resolutionMinutes = cleanPositiveInt(resolutionMinutes, 'Resolution target (minutes)');
  if (isActive !== undefined) out.isActive = cleanBool(isActive, 'isActive');
  return out;
}

export async function createPriority(orgId, body) {
  try {
    const id = await priorityModel.create(orgId, cleanPriority(body, false));
    return priorityModel.findById(orgId, id);
  } catch (error) { return duplicate(error, 'priority'); }
}

export async function updatePriority(orgId, id, body) {
  const priorityId = cleanId(id, 'priority');
  if (!(await priorityModel.findById(orgId, priorityId))) throw new ApiError(404, 'Priority not found.');
  try {
    await priorityModel.update(orgId, priorityId, cleanPriority(body, true));
  } catch (error) { duplicate(error, 'priority'); }
  return priorityModel.findById(orgId, priorityId);
}
