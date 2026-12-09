import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toApiKey = (row) => ({
  id: Number(row.id),
  name: row.name,
  keyPrefix: row.key_prefix,
  lastUsedAt: row.last_used_at,
  revokedAt: row.revoked_at,
  createdAt: row.created_at,
});

export async function list(orgId, db = pool) {
  const [rows] = await db.execute(
    'SELECT id, name, key_prefix, last_used_at, revoked_at, created_at FROM api_keys WHERE organization_id = ? ORDER BY created_at DESC',
    [requireOrgId(orgId)],
  );
  return rows.map(toApiKey);
}

export async function create(orgId, { name, keyPrefix, keyHash, createdBy }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO api_keys (organization_id, name, key_prefix, key_hash, created_by) VALUES (?, ?, ?, ?, ?)',
    [requireOrgId(orgId), name, keyPrefix, keyHash, createdBy],
  );
  return Number(result.insertId);
}

export async function revoke(orgId, id, db = pool) {
  const [result] = await db.execute(
    'UPDATE api_keys SET revoked_at = UTC_TIMESTAMP() WHERE organization_id = ? AND id = ? AND revoked_at IS NULL',
    [requireOrgId(orgId), id],
  );
  return result.affectedRows > 0;
}

// Used by the API key middleware: the key identifies the tenant
export async function findActiveByHash(keyHash, db = pool) {
  const [rows] = await db.execute(
    `SELECT k.id, k.organization_id, o.status AS org_status
     FROM api_keys k JOIN organizations o ON o.id = k.organization_id
     WHERE k.key_hash = ? AND k.revoked_at IS NULL LIMIT 1`,
    [keyHash],
  );
  return rows[0] || null;
}

export async function touch(orgId, id, db = pool) {
  await db.execute('UPDATE api_keys SET last_used_at = UTC_TIMESTAMP() WHERE organization_id = ? AND id = ?', [requireOrgId(orgId), id]);
}
