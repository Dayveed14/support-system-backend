import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

// All report queries cover tickets created between `from` and `to` (UTC datetimes)
const RANGE = 't.organization_id = ? AND t.created_at >= ? AND t.created_at < ?';

const num = (value) => (value == null ? null : Number(value));

export async function summary(orgId, from, to, db = pool) {
  const params = [requireOrgId(orgId), from, to];
  const [rows] = await db.execute(`
    SELECT COUNT(*) AS total,
      SUM(t.status = 'Open') AS open_count,
      SUM(t.status = 'Pending') AS pending_count,
      SUM(t.status = 'Resolved') AS resolved_count,
      SUM(t.status = 'Closed') AS closed_count,
      AVG(TIMESTAMPDIFF(MINUTE, t.created_at, t.first_response_at)) AS avg_first_response_minutes,
      AVG(TIMESTAMPDIFF(MINUTE, t.created_at, t.resolved_at)) AS avg_resolution_minutes,
      SUM(t.response_due_at IS NOT NULL AND COALESCE(t.first_response_at, UTC_TIMESTAMP()) > t.response_due_at) AS response_breaches,
      SUM(t.resolution_due_at IS NOT NULL AND COALESCE(t.resolved_at, UTC_TIMESTAMP()) > t.resolution_due_at) AS resolution_breaches
    FROM tickets t WHERE ${RANGE}
  `, params);
  const r = rows[0];
  return {
    total: Number(r.total),
    byStatus: { Open: num(r.open_count) || 0, Pending: num(r.pending_count) || 0, Resolved: num(r.resolved_count) || 0, Closed: num(r.closed_count) || 0 },
    avgFirstResponseMinutes: r.avg_first_response_minutes == null ? null : Math.round(Number(r.avg_first_response_minutes)),
    avgResolutionMinutes: r.avg_resolution_minutes == null ? null : Math.round(Number(r.avg_resolution_minutes)),
    responseBreaches: num(r.response_breaches) || 0,
    resolutionBreaches: num(r.resolution_breaches) || 0,
  };
}

// dimension: 'category' | 'department' | 'priority'
export async function countBy(orgId, dimension, from, to, db = pool) {
  const join = {
    category: { table: 'categories', column: 'category_id' },
    department: { table: 'departments', column: 'department_id' },
    priority: { table: 'priorities', column: 'priority_id' },
  }[dimension];
  if (!join) throw new Error(`Unknown report dimension: ${dimension}`);
  const [rows] = await db.execute(`
    SELECT COALESCE(x.name, 'None') AS label, COUNT(*) AS count
    FROM tickets t LEFT JOIN ${join.table} x ON x.id = t.${join.column}
    WHERE ${RANGE} GROUP BY label ORDER BY count DESC
  `, [requireOrgId(orgId), from, to]);
  return rows.map((row) => ({ label: row.label, count: Number(row.count) }));
}

export async function perDay(orgId, from, to, db = pool) {
  const [rows] = await db.execute(`
    SELECT DATE_FORMAT(t.created_at, '%Y-%m-%d') AS day, COUNT(*) AS created,
      SUM(t.resolved_at IS NOT NULL) AS resolved
    FROM tickets t WHERE ${RANGE} GROUP BY day ORDER BY day
  `, [requireOrgId(orgId), from, to]);
  return rows.map((row) => ({ day: row.day, created: Number(row.created), resolved: Number(row.resolved) }));
}

export async function agentWorkload(orgId, from, to, db = pool) {
  const id = requireOrgId(orgId);
  const [rows] = await db.execute(`
    SELECT u.id, u.name,
      COUNT(t.id) AS assigned,
      SUM(t.status IN ('Open', 'Pending')) AS active,
      SUM(t.status IN ('Resolved', 'Closed')) AS done,
      AVG(TIMESTAMPDIFF(MINUTE, t.created_at, t.resolved_at)) AS avg_resolution_minutes
    FROM users u
    LEFT JOIN tickets t ON t.assigned_agent_id = u.id AND ${RANGE}
    WHERE u.organization_id = ? AND u.role IN ('agent', 'admin') AND u.is_active = 1
    GROUP BY u.id, u.name ORDER BY assigned DESC, u.name
  `, [id, from, to, id]);
  return rows.map((row) => ({
    agentId: Number(row.id),
    name: row.name,
    assigned: Number(row.assigned),
    active: num(row.active) || 0,
    done: num(row.done) || 0,
    avgResolutionMinutes: row.avg_resolution_minutes == null ? null : Math.round(Number(row.avg_resolution_minutes)),
  }));
}
