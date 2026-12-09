import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

const toWebhook = (row) => ({
  id: Number(row.id),
  url: row.url,
  events: row.events.split(',').filter(Boolean),
  isActive: Boolean(row.is_active),
  createdAt: row.created_at,
});

export async function list(orgId, db = pool) {
  const [rows] = await db.execute(
    'SELECT id, url, events, is_active, created_at FROM webhooks WHERE organization_id = ? ORDER BY created_at DESC',
    [requireOrgId(orgId)],
  );
  return rows.map(toWebhook);
}

export async function findById(orgId, id, db = pool) {
  const [rows] = await db.execute(
    'SELECT id, url, events, is_active, secret_encrypted, created_at FROM webhooks WHERE organization_id = ? AND id = ? LIMIT 1',
    [requireOrgId(orgId), id],
  );
  return rows[0] ? { ...toWebhook(rows[0]), secretEncrypted: rows[0].secret_encrypted } : null;
}

// Active webhooks subscribed to an event, with their encrypted secrets, for delivery
export async function listForEvent(orgId, event, db = pool) {
  const [rows] = await db.execute(
    'SELECT id, url, events, is_active, secret_encrypted, created_at FROM webhooks WHERE organization_id = ? AND is_active = 1',
    [requireOrgId(orgId)],
  );
  return rows
    .map((row) => ({ ...toWebhook(row), secretEncrypted: row.secret_encrypted }))
    .filter((hook) => hook.events.includes(event));
}

export async function create(orgId, { url, events, secretEncrypted }, db = pool) {
  const [result] = await db.execute(
    'INSERT INTO webhooks (organization_id, url, events, secret_encrypted) VALUES (?, ?, ?, ?)',
    [requireOrgId(orgId), url, events.join(','), secretEncrypted],
  );
  return Number(result.insertId);
}

export async function update(orgId, id, { url, events, isActive }, db = pool) {
  const sets = [];
  const params = [];
  if (url !== undefined) { sets.push('url = ?'); params.push(url); }
  if (events !== undefined) { sets.push('events = ?'); params.push(events.join(',')); }
  if (isActive !== undefined) { sets.push('is_active = ?'); params.push(isActive ? 1 : 0); }
  if (!sets.length) return;
  params.push(requireOrgId(orgId), id);
  await db.execute(`UPDATE webhooks SET ${sets.join(', ')} WHERE organization_id = ? AND id = ?`, params);
}

export async function remove(orgId, id, db = pool) {
  const [result] = await db.execute('DELETE FROM webhooks WHERE organization_id = ? AND id = ?', [requireOrgId(orgId), id]);
  return result.affectedRows > 0;
}

export async function logDelivery(orgId, { webhookId, event, statusCode, success, error }, db = pool) {
  await db.execute(
    'INSERT INTO webhook_deliveries (organization_id, webhook_id, event, status_code, success, error) VALUES (?, ?, ?, ?, ?, ?)',
    [requireOrgId(orgId), webhookId, event, statusCode ?? null, success ? 1 : 0, error ? String(error).slice(0, 255) : null],
  );
}

export async function listDeliveries(orgId, webhookId, db = pool) {
  const [rows] = await db.execute(
    `SELECT id, event, status_code, success, error, created_at FROM webhook_deliveries
     WHERE organization_id = ? AND webhook_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`,
    [requireOrgId(orgId), webhookId],
  );
  return rows.map((row) => ({
    id: Number(row.id), event: row.event, statusCode: row.status_code, success: Boolean(row.success), error: row.error, createdAt: row.created_at,
  }));
}
