// Upgrades the old single-organization database to the multi-tenant schema.
// Every existing user and ticket moves into ONE organization you name here.
// Ticket numbers stay the same (TKT-00012 is still TKT-00012).
//
// Usage: npm run migrate:multitenant -- --name "Red Earth Tech" --slug redearth
// Back up the database first. Safe to re-run: it stops if already migrated.
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { env } from '../src/config/env.js';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((part) => {
  const [key, ...rest] = part.trim().split(' ');
  return [key, rest.join(' ').replace(/^"|"$/g, '').trim()];
}));
if (!args.name || !/^[a-z0-9-]{2,60}$/.test(args.slug || '')) {
  console.error('Usage: npm run migrate:multitenant -- --name "Organization Name" --slug org-slug');
  process.exit(1);
}

const db = await mysql.createConnection({
  host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password,
  database: env.db.database, ssl: env.db.ssl, multipleStatements: true, timezone: 'Z',
});
const q = async (sql, params = []) => (await db.query(sql, params))[0];
const columns = async (table) => (await q(
  'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table],
)).map((row) => row.c);

// Drops foreign keys and indexes on a column before dropping the column (needed on MySQL and TiDB)
async function dropColumn(table, column) {
  const fks = await q(`SELECT CONSTRAINT_NAME AS n FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL`, [table, column]);
  for (const { n } of fks) await q(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${n}\``);
  const idx = await q(`SELECT DISTINCT INDEX_NAME AS n FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? AND INDEX_NAME <> 'PRIMARY'`, [table, column]);
  for (const { n } of idx) await q(`ALTER TABLE \`${table}\` DROP INDEX \`${n}\``);
  await q(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``);
}

try {
  const userCols = await columns('users');
  if (!userCols.length) {
    console.error('No users table found. For a fresh install run `npm run setup-db` instead.');
    process.exit(1);
  }
  if (userCols.includes('organization_id')) {
    console.log('Database is already multi-tenant. Nothing to do.');
    process.exit(0);
  }

  console.log('1/6 Creating new tables…');
  const schema = (await fs.readFile(new URL('../database/schema.sql', import.meta.url), 'utf8'))
    .replace(/^CREATE DATABASE.*$/m, '').replace(/^USE .*$/m, '');
  await db.query(schema); // existing users/tickets/ticket_replies are left as they are by IF NOT EXISTS

  console.log(`2/6 Creating organization "${args.name}" (${args.slug})…`);
  const { insertId: orgId } = await q('INSERT INTO organizations (name, slug) VALUES (?, ?)', [args.name, args.slug]);
  const { insertId: deptId } = await q('INSERT INTO departments (organization_id, name) VALUES (?, ?)', [orgId, 'General Support']);
  const ticketCols = await columns('tickets');
  const oldCategories = ticketCols.includes('category')
    ? (await q('SELECT DISTINCT category AS name FROM tickets WHERE category IS NOT NULL')).map((r) => r.name) : [];
  const categories = [...new Set(['Login Issue', 'Payment Issue', 'Technical Error', 'Account Management', 'Billing', 'Feature Request', 'Other', ...oldCategories])];
  for (const name of categories) await q('INSERT INTO categories (organization_id, name, department_id) VALUES (?, ?, ?)', [orgId, name, deptId]);
  const priorities = [['Low', 1, 480, 4320], ['Medium', 2, 240, 2880], ['High', 3, 60, 1440], ['Critical', 4, 15, 240]];
  for (const p of priorities) await q('INSERT INTO priorities (organization_id, name, level, response_minutes, resolution_minutes) VALUES (?, ?, ?, ?, ?)', [orgId, ...p]);

  console.log('3/6 Moving users into the organization (customer becomes requester)…');
  await q("ALTER TABLE users MODIFY role ENUM('customer', 'super_admin', 'admin', 'agent', 'requester') NOT NULL DEFAULT 'requester'");
  await q("UPDATE users SET role = 'requester' WHERE role = 'customer'");
  await q("ALTER TABLE users MODIFY role ENUM('super_admin', 'admin', 'agent', 'requester') NOT NULL DEFAULT 'requester'");
  await q('ALTER TABLE users MODIFY password_hash VARCHAR(255) NULL');
  await q(`ALTER TABLE users
    ADD COLUMN organization_id BIGINT UNSIGNED NULL AFTER id,
    ADD COLUMN department_id BIGINT UNSIGNED NULL,
    ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1`);
  if (!userCols.includes('updated_at')) await q('ALTER TABLE users ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
  await q('UPDATE users SET organization_id = ?', [orgId]);
  await q("UPDATE users SET department_id = ? WHERE role IN ('agent', 'admin')", [deptId]);
  await q(`ALTER TABLE users ADD KEY idx_users_org_role (organization_id, role),
    ADD CONSTRAINT fk_users_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_users_department FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL`);

  console.log('4/6 Upgrading tickets…');
  // requester_id must have exactly the same type as the old users.id for the foreign key
  const [{ t: userIdType }] = await q(`SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'id'`);
  await q(`ALTER TABLE tickets
    ADD COLUMN organization_id BIGINT UNSIGNED NULL AFTER id,
    ADD COLUMN ticket_number INT UNSIGNED NULL AFTER organization_id,
    ADD COLUMN requester_id ${userIdType} NULL,
    ADD COLUMN department_id BIGINT UNSIGNED NULL,
    ADD COLUMN category_id BIGINT UNSIGNED NULL,
    ADD COLUMN priority_id BIGINT UNSIGNED NULL,
    ADD COLUMN source ENUM('web', 'api', 'email') NOT NULL DEFAULT 'web',
    ADD COLUMN response_due_at DATETIME NULL,
    ADD COLUMN resolution_due_at DATETIME NULL,
    ADD COLUMN first_response_at DATETIME NULL,
    ADD COLUMN resolved_at DATETIME NULL`);
  await q('UPDATE tickets SET organization_id = ?, ticket_number = id, department_id = ?', [orgId, deptId]);
  if (ticketCols.includes('customer_id')) await q('UPDATE tickets SET requester_id = customer_id');
  if (ticketCols.includes('category')) {
    await q('UPDATE tickets t JOIN categories c ON c.organization_id = ? AND c.name = t.category SET t.category_id = c.id', [orgId]);
  }
  if (ticketCols.includes('priority')) {
    await q('UPDATE tickets t JOIN priorities p ON p.organization_id = ? AND p.name = t.priority SET t.priority_id = p.id', [orgId]);
  }
  await q("UPDATE tickets SET resolved_at = updated_at WHERE status IN ('Resolved', 'Closed')");
  for (const old of ['customer_id', 'category', 'priority']) if (ticketCols.includes(old)) await dropColumn('tickets', old);
  await q(`ALTER TABLE tickets MODIFY organization_id BIGINT UNSIGNED NOT NULL, MODIFY ticket_number INT UNSIGNED NOT NULL, MODIFY requester_id ${userIdType} NOT NULL`);
  await q(`ALTER TABLE tickets
    ADD UNIQUE KEY uq_tickets_org_number (organization_id, ticket_number),
    ADD KEY idx_tickets_org_status (organization_id, status),
    ADD KEY idx_tickets_org_requester (organization_id, requester_id),
    ADD CONSTRAINT fk_tickets_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_tickets_requester FOREIGN KEY (requester_id) REFERENCES users(id),
    ADD CONSTRAINT fk_tickets_department FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
    ADD CONSTRAINT fk_tickets_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
    ADD CONSTRAINT fk_tickets_priority FOREIGN KEY (priority_id) REFERENCES priorities(id) ON DELETE SET NULL`);
  await q('UPDATE organizations SET ticket_seq = (SELECT COALESCE(MAX(ticket_number), 0) FROM tickets WHERE organization_id = ?) WHERE id = ?', [orgId, orgId]);

  console.log('5/6 Upgrading replies…');
  const replyCols = await columns('ticket_replies');
  if (replyCols.length) {
    await q('ALTER TABLE ticket_replies ADD COLUMN organization_id BIGINT UNSIGNED NULL AFTER id, ADD COLUMN is_internal TINYINT(1) NOT NULL DEFAULT 0');
    await q('UPDATE ticket_replies SET organization_id = ?', [orgId]);
    await q(`ALTER TABLE ticket_replies MODIFY organization_id BIGINT UNSIGNED NOT NULL,
      ADD KEY idx_replies_org_ticket (organization_id, ticket_id),
      ADD CONSTRAINT fk_replies_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE`);
    // First staff reply = first response, so old tickets get sensible report numbers
    await q(`UPDATE tickets t JOIN (
        SELECT r.ticket_id, MIN(r.created_at) AS first_at FROM ticket_replies r
        JOIN users u ON u.id = r.user_id WHERE u.role IN ('agent', 'admin') GROUP BY r.ticket_id
      ) f ON f.ticket_id = t.id SET t.first_response_at = f.first_at`);
  }

  console.log('6/6 Switching on modules (sla, reports, integrations)…');
  for (const key of ['sla', 'reports', 'integrations']) {
    await q('INSERT IGNORE INTO organization_modules (organization_id, module_key, enabled) VALUES (?, ?, 1)', [orgId, key]);
  }

  console.log(`Done. Everyone now belongs to "${args.name}". Users must sign in again to get a new token.`);
} finally {
  await db.end();
}
