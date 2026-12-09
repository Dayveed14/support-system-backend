import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toCategory = (row) => row && ({
  id: Number(row.id),
  name: row.name,
  departmentId: row.department_id == null ? null : Number(row.department_id),
  departmentName: row.department_name ?? null,
  isActive: Boolean(row.is_active),
});

export async function list(orgId, { activeOnly = false } = {}, db = pool) {
  const [rows] = await db.execute(
    `SELECT c.id, c.name, c.department_id, c.is_active, d.name AS department_name
     FROM categories c LEFT JOIN departments d ON d.id = c.department_id
     WHERE c.organization_id = ?${activeOnly ? ' AND c.is_active = 1' : ''} ORDER BY c.name`,
    [requireOrgId(orgId)],
  );
  return rows.map(toCategory);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute(
    'SELECT id, name, department_id, is_active FROM categories WHERE organization_id = ? AND id = ? LIMIT 1',
    [requireOrgId(orgId), id],
  );
  return toCategory(rows[0]);
}

export async function create(orgId, { name, departmentId = null }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO categories (organization_id, name, department_id) VALUES (?, ?, ?)',
    [requireOrgId(orgId), name, departmentId],
  );
  return Number(result.insertId);
}

export async function update(orgId, id, { name, departmentId, isActive }, db = pool) {
  const sets = [];
  const params = [];
  if (name !== undefined) { sets.push('name = ?'); params.push(name); }
  if (departmentId !== undefined) { sets.push('department_id = ?'); params.push(departmentId); }
  if (isActive !== undefined) { sets.push('is_active = ?'); params.push(isActive ? 1 : 0); }
  if (!sets.length) return;
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE categories SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}
