import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { withTransaction } from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { sha256 } from '../utils/crypto.js';
import { cleanEmail, cleanPassword, cleanString } from '../utils/validate.js';
import * as userModel from '../models/user.model.js';
import * as organizationModel from '../models/organization.model.js';
import * as invitationModel from '../models/invitation.model.js';
import * as moduleModel from '../models/module.model.js';

// A precomputed hash so failed logins take the same time whether or not the email exists
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-password', 10);

export const createToken = (user) => jwt.sign(
  { sub: String(user.id), role: user.role, org: user.organizationId ?? null },
  env.jwtSecret,
  { expiresIn: env.jwtExpiresIn, issuer: 'supportdesk-api' },
);

// Everything the frontend needs after sign-in: the user, their organization and its modules
export async function getSession(userId, organizationId) {
  if (organizationId == null) {
    const row = await userModel.findByIdForAuth(userId);
    return { user: userModel.toUser(row), organization: null, modules: [] };
  }
  const [user, organization, modules] = await Promise.all([
    userModel.findById(organizationId, userId),
    organizationModel.findById(organizationId),
    moduleModel.listEnabledKeys(organizationId),
  ]);
  if (!user) throw new ApiError(401, 'User account no longer exists.');
  return { user, organization, modules };
}

export async function login({ email, password }) {
  const cleanedEmail = cleanEmail(email);
  if (typeof password !== 'string' || !password) throw new ApiError(400, 'Password is required.');
  const row = await userModel.findByEmailForLogin(cleanedEmail);
  const ok = await bcrypt.compare(password, row?.password_hash || DUMMY_HASH);
  if (!row || !row.password_hash || !ok || !row.is_active) throw new ApiError(401, 'Invalid email or password.');
  if (row.role !== 'super_admin' && row.org_status !== 'active') {
    throw new ApiError(403, 'This organization has been suspended. Contact your administrator.');
  }
  const organizationId = row.organization_id == null ? null : Number(row.organization_id);
  const session = await getSession(Number(row.id), organizationId);
  return { ...session, token: createToken({ id: row.id, role: row.role, organizationId }) };
}

// Public self-registration: only into an organization that allows it, and only as a requester
export async function registerRequester({ organizationSlug, name, email, password }) {
  const slug = cleanString(organizationSlug, 'Organization', { max: 60 }).toLowerCase();
  const cleanName = cleanString(name, 'Name', { min: 2, max: 100 });
  const cleanedEmail = cleanEmail(email);
  cleanPassword(password);

  const org = await organizationModel.findBySlug(slug);
  if (!org || org.status !== 'active' || !org.allowSelfSignup) {
    throw new ApiError(403, 'This organization does not accept public sign-ups. Ask your administrator for an invitation.');
  }
  if (await userModel.emailExists(cleanedEmail)) throw new ApiError(409, 'An account with this email already exists.');
  const passwordHash = await bcrypt.hash(password, env.bcryptSaltRounds);
  try {
    const id = await userModel.create(org.id, { name: cleanName, email: cleanedEmail, passwordHash, role: 'requester' });
    const session = await getSession(id, org.id);
    return { ...session, token: createToken({ id, role: 'requester', organizationId: org.id }) };
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'An account with this email already exists.');
    throw error;
  }
}

export async function previewInvitation(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw new ApiError(404, 'This invitation link is invalid or has expired.');
  const invite = await invitationModel.findUsableByTokenHash(sha256(token));
  if (!invite || invite.orgStatus !== 'active') throw new ApiError(404, 'This invitation link is invalid or has expired.');
  const organization = await organizationModel.findById(invite.organizationId);
  return {
    email: invite.email,
    role: invite.role,
    organization: { name: organization.name, slug: organization.slug, logoUrl: organization.logoUrl, primaryColor: organization.primaryColor },
  };
}

export async function acceptInvitation(token, { name, password }) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw new ApiError(404, 'This invitation link is invalid or has expired.');
  const cleanName = cleanString(name, 'Name', { min: 2, max: 100 });
  cleanPassword(password);
  const passwordHash = await bcrypt.hash(password, env.bcryptSaltRounds);

  const created = await withTransaction(async (connection) => {
    const invite = await invitationModel.findUsableByTokenHash(sha256(token), connection, { forUpdate: true });
    if (!invite || invite.orgStatus !== 'active') throw new ApiError(404, 'This invitation link is invalid or has expired.');
    if (await userModel.emailExists(invite.email, connection)) {
      throw new ApiError(409, 'An account with this email already exists. Sign in instead.');
    }
    const id = await userModel.create(invite.organizationId, {
      name: cleanName, email: invite.email, passwordHash, role: invite.role, departmentId: invite.departmentId,
    }, connection);
    await invitationModel.markAccepted(invite.organizationId, invite.id, connection);
    return { id, role: invite.role, organizationId: invite.organizationId };
  });

  const session = await getSession(created.id, created.organizationId);
  return { ...session, token: createToken(created) };
}

// Public branding for the sign-in page (step 7). Only safe, public fields.
export async function getPublicOrganization(slug) {
  const org = typeof slug === 'string' ? await organizationModel.findBySlug(slug.toLowerCase()) : null;
  if (!org || org.status !== 'active') throw new ApiError(404, 'Organization not found.');
  return { name: org.name, slug: org.slug, logoUrl: org.logoUrl, primaryColor: org.primaryColor, allowSelfSignup: org.allowSelfSignup };
}

export async function changePassword(user, { currentPassword, newPassword }) {
  cleanPassword(newPassword);
  const row = await userModel.findByEmailForLogin(user.email);
  if (!row?.password_hash || !(await bcrypt.compare(String(currentPassword || ''), row.password_hash))) {
    throw new ApiError(400, 'Your current password is incorrect.');
  }
  const hash = await bcrypt.hash(newPassword, env.bcryptSaltRounds);
  if (user.organizationId == null) {
    throw new ApiError(400, 'Change the platform admin password with the create-super-admin script.');
  }
  await userModel.setPassword(user.organizationId, user.id, hash);
}
