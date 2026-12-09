import { env } from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { randomToken, sha256 } from '../utils/crypto.js';
import { cleanEmail, cleanId } from '../utils/validate.js';
import * as invitationModel from '../models/invitation.model.js';
import * as userModel from '../models/user.model.js';
import * as departmentModel from '../models/department.model.js';

const INVITABLE_ROLES = ['admin', 'agent', 'requester'];

// There is no email sending yet, so the link is returned for the admin to share
export async function createInvitation(orgId, { email, role, departmentId }, invitedBy, db) {
  const cleanedEmail = cleanEmail(email);
  if (!INVITABLE_ROLES.includes(role)) throw new ApiError(400, 'Role must be admin, agent or requester.');
  const deptId = cleanId(departmentId, 'department', { required: false });
  if (deptId && !(await departmentModel.findById(orgId, deptId, db))) throw new ApiError(400, 'Choose a valid department.');
  if (await userModel.emailExists(cleanedEmail, db)) throw new ApiError(409, 'A user with this email already exists.');

  await invitationModel.revokePendingForEmail(orgId, cleanedEmail, db);
  const token = randomToken();
  const expiresAt = new Date(Date.now() + env.inviteTtlHours * 3600 * 1000);
  const id = await invitationModel.create(orgId, {
    email: cleanedEmail, role, departmentId: deptId, tokenHash: sha256(token), invitedBy, expiresAt,
  }, db);
  return { id, email: cleanedEmail, role, expiresAt, inviteUrl: `${env.appUrl}/invite/${token}` };
}

export const listInvitations = (orgId) => invitationModel.list(orgId);

export async function revokeInvitation(orgId, id) {
  if (!(await invitationModel.revoke(orgId, cleanId(id, 'invitation')))) {
    throw new ApiError(404, 'Pending invitation not found.');
  }
}
