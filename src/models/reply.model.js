import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toReply = (row) => ({
  id: Number(row.id),
  ticketId: Number(row.ticket_id),
  authorId: Number(row.user_id),
  authorName: row.author_name,
  role: row.author_role,
  message: row.message,
  isInternal: Boolean(row.is_internal),
  timestamp: row.created_at,
});

export async function listForTickets(orgId, ticketIds, { includeInternal = false } = {}, db = pool) {
  if (!ticketIds.length) return [];
  const placeholders = ticketIds.map(() => '?').join(',');
  const [rows] = await db.execute(
    `SELECT r.id, r.ticket_id, r.user_id, u.name AS author_name, u.role AS author_role, r.message, r.is_internal, r.created_at
     FROM ticket_replies r JOIN users u ON u.id = r.user_id
     WHERE r.organization_id = ? AND r.ticket_id IN (${placeholders})${includeInternal ? '' : ' AND r.is_internal = 0'}
     ORDER BY r.created_at ASC, r.id ASC`,
    [requireOrgId(orgId), ...ticketIds],
  );
  return rows.map(toReply);
}

export async function create(orgId, { ticketId, userId, message, isInternal = false }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO ticket_replies (organization_id, ticket_id, user_id, message, is_internal) VALUES (?, ?, ?, ?, ?)',
    [requireOrgId(orgId), ticketId, userId, message, isInternal ? 1 : 0],
  );
  return Number(result.insertId);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute(
    `SELECT r.id, r.ticket_id, r.user_id, u.name AS author_name, u.role AS author_role, r.message, r.is_internal, r.created_at
     FROM ticket_replies r JOIN users u ON u.id = r.user_id
     WHERE r.organization_id = ? AND r.id = ? LIMIT 1`,
    [requireOrgId(orgId), id],
  );
  return rows[0] ? toReply(rows[0]) : null;
}
