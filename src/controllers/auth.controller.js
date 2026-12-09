import * as authService from '../services/auth.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const login = asyncHandler(async (req, res) => {
  res.json({ success: true, message: 'Signed in successfully.', data: await authService.login(req.body || {}) });
});

export const register = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, message: 'Account created successfully.', data: await authService.registerRequester(req.body || {}) });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await authService.getSession(req.user.id, req.user.organizationId) });
});

export const changePassword = asyncHandler(async (req, res) => {
  await authService.changePassword(req.user, req.body || {});
  res.json({ success: true, message: 'Password updated.' });
});

export const previewInvitation = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await authService.previewInvitation(req.params.token) });
});

export const acceptInvitation = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, message: 'Welcome aboard.', data: await authService.acceptInvitation(req.params.token, req.body || {}) });
});

export const publicOrganization = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { organization: await authService.getPublicOrganization(req.params.slug) } });
});
