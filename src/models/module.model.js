import pool from '../config/database.js';
import { requireOrgId } from '../utils/tenant.js';

export async function listCatalog(db = pool) {
  const [rows] = await db.execute('SELECT module_key, name, description FROM modules ORDER BY name');
  return rows.map((row) => ({ key: row.module_key, name: row.name, description: row.description }));
}

export async function exists(moduleKey, db = pool) {
  const [rows] = await db.execute('SELECT module_key FROM modules WHERE module_key = ? LIMIT 1', [moduleKey]);
  return rows.length > 0;
}

// Keys of the modules switched on for an organization
export async function listEnabledKeys(orgId, db = pool) {
  const [rows] = await db.execute(
    'SELECT module_key FROM organization_modules WHERE organization_id = ? AND enabled = 1',
    [requireOrgId(orgId)],
  );
  return rows.map((row) => row.module_key);
}

export async function isEnabled(orgId, moduleKey, db = pool) {
  const [rows] = await db.execute(
    'SELECT 1 FROM organization_modules WHERE organization_id = ? AND module_key = ? AND enabled = 1 LIMIT 1',
    [requireOrgId(orgId), moduleKey],
  );
  return rows.length > 0;
}

export async function setEnabled(orgId, moduleKey, enabled, db = pool) {
  await db.execute(
    `INSERT INTO organization_modules (organization_id, module_key, enabled) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)`,
    [requireOrgId(orgId), moduleKey, enabled ? 1 : 0],
  );
}
