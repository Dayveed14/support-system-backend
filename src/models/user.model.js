import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

export const toUser = (row) => row && ({
  id: Number(row.id),
  organizationId: row.organization_id == null ? null : Number(row.organization_id),
  name: row.name,
  email: row.email,
  role: row.role,
  departmentId: row.department_id == null ? null : Number(row.department_id),
  departmentName: row.department_name ?? null,
  isActive: Boolean(row.is_active),
  createdAt: row.created_at,
  avatar: row.name.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
});

// --- Lookups used before we know the tenant (login, auth middleware) -------

export async function findByEmailForLogin(email, db = pool) {
  const [rows] = await db.execute(
    `SELECT u.*, o.status AS org_status FROM users u
     LEFT JOIN organizations o ON o.id = u.organization_id
     WHERE u.email = ? LIMIT 1`,
    [email],
  );
  return rows[0] || null;
}

export async function findByIdForAuth(id, db = pool) {
  const [rows] = await db.execute(
    `SELECT u.id, u.organization_id, u.name, u.email, u.role, u.department_id, u.is_active, u.created_at,
       o.status AS org_status
     FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
     WHERE u.id = ? LIMIT 1`,
    [id],
  );
  return rows[0] || null;
}

export async function emailExists(email, db = pool) {
  const [rows] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  return rows.length > 0;
}

export async function createSuperAdmin({ name, email, passwordHash }, db = pool) {
  const [result] = await db.execute(
    "INSERT INTO users (organization_id, name, email, password_hash, role) VALUES (NULL, ?, ?, ?, 'super_admin')",
    [name, email, passwordHash],
  );
  return Number(result.insertId);
}

// --- Tenant-scoped ---------------------------------------------------------

export async function create(orgId, { name, email, passwordHash, role, departmentId = null }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO users (organization_id, name, email, password_hash, role, department_id) VALUES (?, ?, ?, ?, ?, ?)',
    [requireOrgId(orgId), name, email, passwordHash, role, departmentId],
  );
  return Number(result.insertId);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute(
    `SELECT u.id, u.organization_id, u.name, u.email, u.role, u.department_id, u.is_active, u.created_at,
       d.name AS department_name
     FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.organization_id = ? AND u.id = ? LIMIT 1`,
    [requireOrgId(orgId), id],
  );
  return toUser(rows[0]);
}

export async function findByEmail(orgId, email, db = pool) {
  const [rows] = await db.execute(
    'SELECT * FROM users WHERE organization_id = ? AND email = ? LIMIT 1',
    [requireOrgId(orgId), email],
  );
  return rows[0] || null;
}

export async function list(orgId, { roles } = {}, db = pool) {
  const params = [requireOrgId(orgId)];
  let sql = `SELECT u.id, u.organization_id, u.name, u.email, u.role, u.department_id, u.is_active, u.created_at,
      d.name AS department_name
    FROM users u LEFT JOIN departments d ON d.id = u.department_id
    WHERE u.organization_id = ?`;
  if (roles?.length) {
    sql += ` AND u.role IN (${roles.map(() => '?').join(',')})`;
    params.push(...roles);
  }
  sql += ' ORDER BY u.name ASC';
  const [rows] = await db.execute(sql, params);
  return rows.map(toUser);
}

export async function update(orgId, id, { role, departmentId, isActive, name }, db = pool) {
  const sets = [];
  const params = [];
  if (name !== undefined) { sets.push('name = ?'); params.push(name); }
  if (role !== undefined) { sets.push('role = ?'); params.push(role); }
  if (departmentId !== undefined) { sets.push('department_id = ?'); params.push(departmentId); }
  if (isActive !== undefined) { sets.push('is_active = ?'); params.push(isActive ? 1 : 0); }
  if (!sets.length) return;
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE users SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}

export async function setPassword(orgId, id, passwordHash, db = pool) {
  await db.execute('UPDATE users SET password_hash = ? WHERE organization_id = ? AND id = ?', [passwordHash, requireOrgId(orgId), id]);
}

export async function countActiveAdmins(orgId, db = pool) {
  const [rows] = await db.execute(
    "SELECT COUNT(*) AS n FROM users WHERE organization_id = ? AND role = 'admin' AND is_active = 1",
    [requireOrgId(orgId)],
  );
  return Number(rows[0].n);
}
