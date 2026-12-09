import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import * as userModel from '../models/user.model.js';

/**
 * Verifies the JWT, then re-loads the user so that deactivated users,
 * suspended organizations and role changes take effect immediately.
 * Sets req.user = { id, role, organizationId, departmentId, name, email }.
 * The organization always comes from the token + database, never from the request.
 */
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(new ApiError(401, 'Authentication required.'));
  let payload;
  try {
    payload = jwt.verify(header.slice(7), env.jwtSecret, { issuer: 'supportdesk-api' });
  } catch {
    return next(new ApiError(401, 'Your session is invalid or has expired. Please sign in again.'));
  }
  try {
    const row = await userModel.findByIdForAuth(Number(payload.sub));
    const tokenOrg = payload.org == null ? null : Number(payload.org);
    const rowOrg = row?.organization_id == null ? null : Number(row.organization_id);
    if (!row || !row.is_active || tokenOrg !== rowOrg) {
      return next(new ApiError(401, 'Your session is no longer valid. Please sign in again.'));
    }
    if (row.role !== 'super_admin' && row.org_status !== 'active') {
      return next(new ApiError(403, 'This organization has been suspended. Contact your administrator.'));
    }
    req.user = {
      id: Number(row.id),
      role: row.role,
      organizationId: rowOrg,
      departmentId: row.department_id == null ? null : Number(row.department_id),
      name: row.name,
      email: row.email,
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new ApiError(403, 'You do not have permission to perform this action.'));
  }
  return next();
};

// For tenant routes: the caller must belong to an organization (super admins do not)
export function requireOrgMember(req, res, next) {
  if (!req.user?.organizationId) {
    return next(new ApiError(403, 'This area is only available inside an organization.'));
  }
  req.orgId = req.user.organizationId;
  return next();
}
