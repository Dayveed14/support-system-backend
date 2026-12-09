import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const COLUMNS = `id, name, slug, status, plan, allow_self_signup, logo_url, primary_color,
  support_email, created_at, updated_at`;

export const toOrganization = (row) => row && ({
  id: Number(row.id),
  name: row.name,
  slug: row.slug,
  status: row.status,
  plan: row.plan,
  allowSelfSignup: Boolean(row.allow_self_signup),
  logoUrl: row.logo_url,
  primaryColor: row.primary_color,
  supportEmail: row.support_email,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export async function findById(orgId, db = pool) {
  const [rows] = await db.execute(`SELECT ${COLUMNS} FROM organizations WHERE id = ? LIMIT 1`, [requireOrgId(orgId)]);
  return toOrganization(rows[0]);
}

export async function findBySlug(slug, db = pool) {
  const [rows] = await db.execute(`SELECT ${COLUMNS} FROM organizations WHERE slug = ? LIMIT 1`, [slug]);
  return toOrganization(rows[0]);
}

// Platform-level list for the super admin console, with simple counts
export async function listAll(db = pool) {
  const [rows] = await db.execute(`
    SELECT ${COLUMNS.split(',').map((c) => `o.${c.trim()}`).join(', ')},
      (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) AS user_count,
      (SELECT COUNT(*) FROM tickets t WHERE t.organization_id = o.id) AS ticket_count
    FROM organizations o ORDER BY o.created_at DESC
  `);
  return rows.map((row) => ({ ...toOrganization(row), userCount: Number(row.user_count), ticketCount: Number(row.ticket_count) }));
}

export async function create({ name, slug, plan, allowSelfSignup = false }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO organizations (name, slug, plan, allow_self_signup) VALUES (?, ?, ?, ?)',
    [name, slug, plan || 'standard', allowSelfSignup ? 1 : 0],
  );
  return Number(result.insertId);
}

const UPDATABLE = {
  name: 'name',
  status: 'status',
  plan: 'plan',
  allowSelfSignup: 'allow_self_signup',
  logoUrl: 'logo_url',
  primaryColor: 'primary_color',
  supportEmail: 'support_email',
};

export async function update(orgId, changes, db = pool) {
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (changes[key] !== undefined) {
      sets.push(`${column} = ?`);
      params.push(typeof changes[key] === 'boolean' ? Number(changes[key]) : changes[key]);
    }
  }
  if (!sets.length) return;
  params.push(requireOrgId(orgId));
  await db.execute(`UPDATE organizations SET ${sets.join(', ')} WHERE id = ?`, params);
}

// Per-organization ticket numbers (TKT-00001 restarts for each org).
// Must run inside a transaction: the row lock serialises concurrent creates.
export async function nextTicketNumber(orgId, connection) {
  const id = requireOrgId(orgId);
  const [rows] = await connection.execute('SELECT ticket_seq FROM organizations WHERE id = ? FOR UPDATE', [id]);
  const next = Number(rows[0].ticket_seq) + 1;
  await connection.execute('UPDATE organizations SET ticket_seq = ? WHERE id = ?', [next, id]);
  return next;
}
