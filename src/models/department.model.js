import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toDepartment = (row) => row && ({ id: Number(row.id), name: row.name, isActive: Boolean(row.is_active) });

export async function list(orgId, { activeOnly = false } = {}, db = pool) {
  const [rows] = await db.execute(
    `SELECT id, name, is_active FROM departments WHERE organization_id = ?${activeOnly ? ' AND is_active = 1' : ''} ORDER BY name`,
    [requireOrgId(orgId)],
  );
  return rows.map(toDepartment);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute('SELECT id, name, is_active FROM departments WHERE organization_id = ? AND id = ? LIMIT 1', [requireOrgId(orgId), id]);
  return toDepartment(rows[0]);
}

export async function create(orgId, { name }, db = pool) {
  const [result] = await db.execute('INSERT INTO departments (organization_id, name) VALUES (?, ?)', [requireOrgId(orgId), name]);
  return Number(result.insertId);
}

export async function update(orgId, id, { name, isActive }, db = pool) {
  const sets = [];
  const params = [];
  if (name !== undefined) { sets.push('name = ?'); params.push(name); }
  if (isActive !== undefined) { sets.push('is_active = ?'); params.push(isActive ? 1 : 0); }
  if (!sets.length) return;
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE departments SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}
