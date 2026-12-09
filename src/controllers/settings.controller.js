import * as settingsService from '../services/settings.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const context = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await settingsService.getOrgContext(req.orgId) });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await settingsService.getSettings(req.orgId) });
});

export const updateProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, message: 'Organization updated.', data: { organization: await settingsService.updateProfile(req.orgId, req.body || {}) } });
});

export const createDepartment = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: { department: await settingsService.createDepartment(req.orgId, req.body || {}) } });
});
export const updateDepartment = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { department: await settingsService.updateDepartment(req.orgId, req.params.id, req.body || {}) } });
});

export const createCategory = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: { category: await settingsService.createCategory(req.orgId, req.body || {}) } });
});
export const updateCategory = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { category: await settingsService.updateCategory(req.orgId, req.params.id, req.body || {}) } });
});

export const createPriority = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: { priority: await settingsService.createPriority(req.orgId, req.body || {}) } });
});
export const updatePriority = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { priority: await settingsService.updatePriority(req.orgId, req.params.id, req.body || {}) } });
});
