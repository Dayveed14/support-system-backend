import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toInvitation = (row) => row && ({
  id: Number(row.id),
  organizationId: Number(row.organization_id),
  email: row.email,
  role: row.role,
  departmentId: row.department_id == null ? null : Number(row.department_id),
  expiresAt: row.expires_at,
  acceptedAt: row.accepted_at,
  revokedAt: row.revoked_at,
  createdAt: row.created_at,
  status: row.accepted_at ? 'accepted' : row.revoked_at ? 'revoked' : new Date(row.expires_at) < new Date() ? 'expired' : 'pending',
});

export async function create(orgId, { email, role, departmentId, tokenHash, invitedBy, expiresAt }, db = pool) {
  const [result] = await db.execute(
    `INSERT INTO invitations (organization_id, email, role, department_id, token_hash, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [requireOrgId(orgId), email, role, departmentId, tokenHash, invitedBy, expiresAt],
  );
  return Number(result.insertId);
}

export async function list(orgId, db = pool) {
  const [rows] = await db.execute(
    'SELECT * FROM invitations WHERE organization_id = ? ORDER BY created_at DESC LIMIT 200',
    [requireOrgId(orgId)],
  );
  return rows.map(toInvitation);
}

export async function revoke(orgId, id, db = pool) {
  const [result] = await db.execute(
    'UPDATE invitations SET revoked_at = UTC_TIMESTAMP() WHERE organization_id = ? AND id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
    [requireOrgId(orgId), id],
  );
  return result.affectedRows > 0;
}

// Revoke any older pending invites for the same address so only the newest link works
export async function revokePendingForEmail(orgId, email, db = pool) {
  await db.execute(
    'UPDATE invitations SET revoked_at = UTC_TIMESTAMP() WHERE organization_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL',
    [requireOrgId(orgId), email],
  );
}

// Public lookup by token: the token itself identifies the tenant
export async function findUsableByTokenHash(tokenHash, db = pool, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT i.*, o.name AS org_name, o.slug AS org_slug, o.status AS org_status
     FROM invitations i JOIN organizations o ON o.id = i.organization_id
     WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > UTC_TIMESTAMP()
     LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) return null;
  return { ...toInvitation(row), orgName: row.org_name, orgSlug: row.org_slug, orgStatus: row.org_status };
}

export async function markAccepted(orgId, id, db = pool) {
  await db.execute('UPDATE invitations SET accepted_at = UTC_TIMESTAMP() WHERE organization_id = ? AND id = ?', [requireOrgId(orgId), id]);
}
