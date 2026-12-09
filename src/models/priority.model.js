import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toPriority = (row) => row && ({
  id: Number(row.id),
  name: row.name,
  level: Number(row.level),
  responseMinutes: row.response_minutes == null ? null : Number(row.response_minutes),
  resolutionMinutes: row.resolution_minutes == null ? null : Number(row.resolution_minutes),
  isActive: Boolean(row.is_active),
});

const COLUMNS = 'id, name, level, response_minutes, resolution_minutes, is_active';

export async function list(orgId, { activeOnly = false } = {}, db = pool) {
  const [rows] = await db.execute(
    `SELECT ${COLUMNS} FROM priorities WHERE organization_id = ?${activeOnly ? ' AND is_active = 1' : ''} ORDER BY level, name`,
    [requireOrgId(orgId)],
  );
  return rows.map(toPriority);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute(`SELECT ${COLUMNS} FROM priorities WHERE organization_id = ? AND id = ? LIMIT 1`, [requireOrgId(orgId), id]);
  return toPriority(rows[0]);
}

export async function create(orgId, { name, level, responseMinutes = null, resolutionMinutes = null }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO priorities (organization_id, name, level, response_minutes, resolution_minutes) VALUES (?, ?, ?, ?, ?)',
    [requireOrgId(orgId), name, level, responseMinutes, resolutionMinutes],
  );
  return Number(result.insertId);
}

export async function update(orgId, id, changes, db = pool) {
  const map = { name: 'name', level: 'level', responseMinutes: 'response_minutes', resolutionMinutes: 'resolution_minutes', isActive: 'is_active' };
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(map)) {
    if (changes[key] !== undefined) {
      sets.push(`${column} = ?`);
      params.push(typeof changes[key] === 'boolean' ? Number(changes[key]) : changes[key]);
    }
  }
  if (!sets.length) return;
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE priorities SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}
