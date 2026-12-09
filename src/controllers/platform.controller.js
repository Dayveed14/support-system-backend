import * as organizationService from '../services/organization.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { organizations: await organizationService.listOrganizations() } });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await organizationService.getOrganization(req.params.orgId) });
});

export const create = asyncHandler(async (req, res) => {
  const result = await organizationService.createOrganization(req.body || {}, req.user.id);
  res.status(201).json({ success: true, message: 'Organization created. Send the invite link to its admin.', data: result });
});

export const update = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { organization: await organizationService.updateOrganization(req.params.orgId, req.body || {}) } });
});

export const setModule = asyncHandler(async (req, res) => {
  const modules = await organizationService.setModule(req.params.orgId, req.params.moduleKey, req.body?.enabled);
  res.json({ success: true, data: { modules } });
});

export const inviteAdmin = asyncHandler(async (req, res) => {
  const invitation = await organizationService.inviteAdmin(req.params.orgId, req.body || {}, req.user.id);
  res.status(201).json({ success: true, data: { invitation } });
});

export const modules = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { modules: await organizationService.listModuleCatalog() } });
});
