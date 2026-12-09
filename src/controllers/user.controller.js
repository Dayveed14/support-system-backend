import * as userService from '../services/user.service.js';
import * as invitationService from '../services/invitation.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { users: await userService.listUsers(req.orgId) } });
});

export const update = asyncHandler(async (req, res) => {
  const user = await userService.updateUser(req.orgId, req.params.userId, req.body || {}, req.user);
  res.json({ success: true, message: 'User updated.', data: { user } });
});

export const listInvitations = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { invitations: await invitationService.listInvitations(req.orgId) } });
});

export const createInvitation = asyncHandler(async (req, res) => {
  const invitation = await invitationService.createInvitation(req.orgId, req.body || {}, req.user.id);
  res.status(201).json({ success: true, message: 'Invitation created. Share the link with the new member.', data: { invitation } });
});

export const revokeInvitation = asyncHandler(async (req, res) => {
  await invitationService.revokeInvitation(req.orgId, req.params.invitationId);
  res.json({ success: true, message: 'Invitation revoked.' });
});
