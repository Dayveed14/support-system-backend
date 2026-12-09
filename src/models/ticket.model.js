import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const SELECT = `
  SELECT t.id, t.organization_id, t.ticket_number, t.title, t.description, t.status, t.source,
    t.requester_id, r.name AS requester_name, r.email AS requester_email,
    t.assigned_agent_id, a.name AS agent_name,
    t.department_id, d.name AS department_name,
    t.category_id, c.name AS category_name,
    t.priority_id, p.name AS priority_name, p.level AS priority_level,
    t.response_due_at, t.resolution_due_at, t.first_response_at, t.resolved_at,
    t.created_at, t.updated_at
  FROM tickets t
  JOIN users r ON r.id = t.requester_id
  LEFT JOIN users a ON a.id = t.assigned_agent_id
  LEFT JOIN departments d ON d.id = t.department_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN priorities p ON p.id = t.priority_id
`;

export const formatNumber = (n) => `TKT-${String(n).padStart(5, '0')}`;

const toTicket = (row) => row && ({
  id: formatNumber(row.ticket_number),
  dbId: Number(row.id),
  number: Number(row.ticket_number),
  title: row.title,
  description: row.description,
  status: row.status,
  source: row.source,
  requesterId: Number(row.requester_id),
  requesterName: row.requester_name,
  requesterEmail: row.requester_email,
  assignedAgentId: row.assigned_agent_id == null ? null : Number(row.assigned_agent_id),
  assignedAgentName: row.agent_name || null,
  departmentId: row.department_id == null ? null : Number(row.department_id),
  departmentName: row.department_name || null,
  categoryId: row.category_id == null ? null : Number(row.category_id),
  category: row.category_name || 'Uncategorised',
  priorityId: row.priority_id == null ? null : Number(row.priority_id),
  priority: row.priority_name || 'None',
  priorityLevel: row.priority_level == null ? 0 : Number(row.priority_level),
  responseDueAt: row.response_due_at,
  resolutionDueAt: row.resolution_due_at,
  firstResponseAt: row.first_response_at,
  resolvedAt: row.resolved_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * scope decides which tickets a caller can see inside the organization:
 *   { type: 'all' }                                  admins, API keys
 *   { type: 'requester', userId }                    requesters: their own tickets
 *   { type: 'agent', userId, departmentId }          agents: assigned to them, or unassigned in their department
 */
function scopeClause(scope, alias = 't') {
  if (scope.type === 'all') return { sql: '', params: [] };
  if (scope.type === 'requester') return { sql: ` AND ${alias}.requester_id = ?`, params: [scope.userId] };
  if (scope.type === 'agent') {
    if (scope.departmentId) {
      return {
        sql: ` AND (${alias}.assigned_agent_id = ? OR (${alias}.assigned_agent_id IS NULL AND (${alias}.department_id = ? OR ${alias}.department_id IS NULL)))`,
        params: [scope.userId, scope.departmentId],
      };
    }
    return { sql: ` AND (${alias}.assigned_agent_id = ? OR ${alias}.assigned_agent_id IS NULL)`, params: [scope.userId] };
  }
  throw new Error(`Unknown ticket scope: ${scope.type}`);
}

export async function list(orgId, scope, { status, limit = 500 } = {}, db = pool) {
  const s = scopeClause(scope);
  const params = [requireOrgId(orgId), ...s.params];
  let sql = `${SELECT} WHERE t.organization_id = ?${s.sql}`;
  if (status) { sql += ' AND t.status = ?'; params.push(status); }
  sql += ` ORDER BY t.updated_at DESC, t.id DESC LIMIT ${Math.min(Number(limit) || 500, 1000)}`;
  const [rows] = await db.execute(sql, params);
  return rows.map(toTicket);
}

export async function findById(orgId, id, scope = { type: 'all' }, db = pool) {
  const s = scopeClause(scope);
  const [rows] = await db.execute(`${SELECT} WHERE t.organization_id = ? AND t.id = ?${s.sql} LIMIT 1`, [requireOrgId(orgId), id, ...s.params]);
  return toTicket(rows[0]);
}

export async function findByNumber(orgId, number, scope = { type: 'all' }, db = pool) {
  const s = scopeClause(scope);
  const [rows] = await db.execute(`${SELECT} WHERE t.organization_id = ? AND t.ticket_number = ?${s.sql} LIMIT 1`, [requireOrgId(orgId), number, ...s.params]);
  return toTicket(rows[0]);
}

export async function create(orgId, data, db = pool) {
  const [result] = await db.execute(
    `INSERT INTO tickets (organization_id, ticket_number, requester_id, department_id, category_id, priority_id,
       title, description, status, source, response_due_at, resolution_due_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?)`,
    [requireOrgId(orgId), data.ticketNumber, data.requesterId, data.departmentId, data.categoryId, data.priorityId,
      data.title, data.description, data.source || 'web', data.responseDueAt || null, data.resolutionDueAt || null],
  );
  return Number(result.insertId);
}

export async function update(orgId, id, changes, db = pool) {
  const map = {
    status: 'status',
    assignedAgentId: 'assigned_agent_id',
    departmentId: 'department_id',
    firstResponseAt: 'first_response_at',
    resolvedAt: 'resolved_at',
  };
  const sets = ['updated_at = CURRENT_TIMESTAMP'];
  const params = [];
  for (const [key, column] of Object.entries(map)) {
    if (changes[key] !== undefined) { sets.push(`${column} = ?`); params.push(changes[key]); }
  }
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE tickets SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}

// Unassign every open ticket held by an agent (used when an agent is deactivated)
export async function unassignAgent(orgId, agentId, db = pool) {
  await db.execute(
    "UPDATE tickets SET assigned_agent_id = NULL WHERE organization_id = ? AND assigned_agent_id = ? AND status IN ('Open', 'Pending')",
    [requireOrgId(orgId), agentId],
  );
}
