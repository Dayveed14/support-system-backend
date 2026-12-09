// End-to-end API tests. Needs a throwaway database whose name ends in "_test".
// Run: npm test   (uses the DB settings in .env; the database is wiped first)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';

if (!env.db.database.endsWith('_test')) throw new Error('Refusing to run: DB_NAME must end in _test because the tests wipe it.');

let server; let base; let pool; let receiver; let receiverUrl;
const received = [];

async function api(method, path, { token, apiKey, body, origin } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(apiKey ? { 'X-Api-Key': apiKey } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json, data: json.data, headers: res.headers };
}

const tokenFromUrl = (url) => url.split('/invite/')[1];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const S = {}; // shared state between tests, in order

before(async () => {
  const admin = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, multipleStatements: true });
  await admin.query(`DROP DATABASE IF EXISTS \`${env.db.database}\`; CREATE DATABASE \`${env.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; USE \`${env.db.database}\`;`);
  const schema = (await fs.readFile(new URL('../database/schema.sql', import.meta.url), 'utf8')).replace(/^CREATE DATABASE.*$/m, '').replace(/^USE .*$/m, '');
  await admin.query(schema);
  await admin.query("INSERT INTO users (organization_id, name, email, password_hash, role) VALUES (NULL, 'Platform Owner', 'owner@platform.test', ?, 'super_admin')", [await bcrypt.hash('platform-pass-123', 4)]);
  await admin.end();

  pool = (await import('../src/config/database.js')).default;
  const app = (await import('../src/app.js')).default;
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;

  receiver = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => { received.push({ headers: req.headers, raw, body: JSON.parse(raw) }); res.end('ok'); });
  }).listen(0);
  receiverUrl = `http://127.0.0.1:${receiver.address().port}/hook`;
});

after(async () => {
  server?.close();
  receiver?.close();
  await pool?.end();
});

// ---------------------------------------------------------------- Step 2 ----

test('platform owner signs in and onboards two organizations', async () => {
  const login = await api('POST', '/auth/login', { body: { email: 'owner@platform.test', password: 'platform-pass-123' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, 'super_admin');
  S.owner = login.data.token;

  const a = await api('POST', '/platform/organizations', { token: S.owner, body: { name: 'Alpha Bank', slug: 'alpha', adminEmail: 'admin@alpha.test', modules: ['sla', 'reports', 'integrations'] } });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.match(a.data.adminInvitation.inviteUrl, /\/invite\//);
  S.alphaId = a.data.organization.id;
  S.alphaAdminInvite = tokenFromUrl(a.data.adminInvitation.inviteUrl);

  const b = await api('POST', '/platform/organizations', { token: S.owner, body: { name: 'Beta Ministry', slug: 'beta', adminEmail: 'admin@beta.test' } });
  assert.equal(b.status, 201);
  S.betaId = b.data.organization.id;
  S.betaAdminInvite = tokenFromUrl(b.data.adminInvitation.inviteUrl);

  const dup = await api('POST', '/platform/organizations', { token: S.owner, body: { name: 'Again', slug: 'alpha', adminEmail: 'x@alpha.test' } });
  assert.equal(dup.status, 409);
  const reserved = await api('POST', '/platform/organizations', { token: S.owner, body: { name: 'Bad', slug: 'api', adminEmail: 'x@bad.test' } });
  assert.equal(reserved.status, 400);

  const list = await api('GET', '/platform/organizations', { token: S.owner });
  assert.equal(list.data.organizations.length, 2);
});

test('organization admins accept their invitations', async () => {
  const preview = await api('GET', `/auth/invitations/${S.alphaAdminInvite}`);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.organization.name, 'Alpha Bank');
  assert.equal(preview.data.role, 'admin');

  const acc = await api('POST', `/auth/invitations/${S.alphaAdminInvite}/accept`, { body: { name: 'Ada Alpha', password: 'alpha-admin-pass' } });
  assert.equal(acc.status, 201, JSON.stringify(acc.body));
  assert.equal(acc.data.user.role, 'admin');
  assert.deepEqual(acc.data.modules.sort(), ['integrations', 'reports', 'sla']);
  S.alphaAdmin = acc.data.token;

  const again = await api('POST', `/auth/invitations/${S.alphaAdminInvite}/accept`, { body: { name: 'Ada Again', password: 'alpha-admin-pass' } });
  assert.equal(again.status, 404, 'an invite link works once');

  const accB = await api('POST', `/auth/invitations/${S.betaAdminInvite}/accept`, { body: { name: 'Bola Beta', password: 'beta-admin-pass1' } });
  assert.equal(accB.status, 201);
  S.betaAdmin = accB.data.token;
  assert.deepEqual(accB.data.modules, []);
});

test('admins invite agents and requesters; members join', async () => {
  const ctx = await api('GET', '/settings/context', { token: S.alphaAdmin });
  S.alphaDept = ctx.data.departments[0].id;

  const inv = await api('POST', '/users/invitations', { token: S.alphaAdmin, body: { email: 'agent@alpha.test', role: 'agent', departmentId: S.alphaDept } });
  assert.equal(inv.status, 201);
  const agent = await api('POST', `/auth/invitations/${tokenFromUrl(inv.data.invitation.inviteUrl)}/accept`, { body: { name: 'Agent Alpha', password: 'agent-pass-123' } });
  S.alphaAgent = agent.data.token;
  S.alphaAgentId = agent.data.user.id;
  assert.equal(agent.data.user.departmentId, S.alphaDept);

  const inv2 = await api('POST', '/users/invitations', { token: S.alphaAdmin, body: { email: 'staff@alpha.test', role: 'requester' } });
  const req = await api('POST', `/auth/invitations/${tokenFromUrl(inv2.data.invitation.inviteUrl)}/accept`, { body: { name: 'Staff Alpha', password: 'staff-pass-123' } });
  S.alphaRequester = req.data.token;
  S.alphaRequesterId = req.data.user.id;

  const inv3 = await api('POST', '/users/invitations', { token: S.betaAdmin, body: { email: 'agent@beta.test', role: 'agent' } });
  const agentB = await api('POST', `/auth/invitations/${tokenFromUrl(inv3.data.invitation.inviteUrl)}/accept`, { body: { name: 'Agent Beta', password: 'agent-pass-123' } });
  S.betaAgent = agentB.data.token;

  const inv4 = await api('POST', '/users/invitations', { token: S.betaAdmin, body: { email: 'staff@beta.test', role: 'requester' } });
  const reqB = await api('POST', `/auth/invitations/${tokenFromUrl(inv4.data.invitation.inviteUrl)}/accept`, { body: { name: 'Staff Beta', password: 'staff-pass-123' } });
  S.betaRequester = reqB.data.token;

  const dupe = await api('POST', '/users/invitations', { token: S.alphaAdmin, body: { email: 'staff@beta.test', role: 'agent' } });
  assert.equal(dupe.status, 409, 'an email belongs to one account');

  const forbidden = await api('POST', '/users/invitations', { token: S.alphaAgent, body: { email: 'x@alpha.test', role: 'admin' } });
  assert.equal(forbidden.status, 403, 'agents cannot invite');

  const users = await api('GET', '/users', { token: S.alphaAdmin });
  assert.equal(users.data.users.length, 3);
  assert.ok(users.data.users.every((u) => u.email.endsWith('@alpha.test')));
});

test('self sign-up only works where the organization allows it', async () => {
  const closed = await api('POST', '/auth/register', { body: { organizationSlug: 'alpha', name: 'Walk In', email: 'walkin@x.test', password: 'walkin-pass' } });
  assert.equal(closed.status, 403);
  await api('PATCH', '/settings/organization', { token: S.alphaAdmin, body: { allowSelfSignup: true } });
  const open = await api('POST', '/auth/register', { body: { organizationSlug: 'alpha', name: 'Walk In', email: 'walkin@x.test', password: 'walkin-pass' } });
  assert.equal(open.status, 201);
  assert.equal(open.data.user.role, 'requester', 'public sign-up can never pick its own role');
});

// ---------------------------------------------------------- Steps 1 + 3 ----

test('tickets: create, per-org numbering, replies, assignment, status', async () => {
  const ctxA = await api('GET', '/settings/context', { token: S.alphaRequester });
  S.alphaCategory = ctxA.data.categories[0].id;
  S.alphaHigh = ctxA.data.priorities.find((p) => p.name === 'High').id;
  const ctxB = await api('GET', '/settings/context', { token: S.betaRequester });
  S.betaCategory = ctxB.data.categories[0].id;
  S.betaPriority = ctxB.data.priorities[0].id;

  const t1 = await api('POST', '/tickets', { token: S.alphaRequester, body: { title: 'ATM card blocked', description: 'My ATM card was blocked after 3 tries.', categoryId: S.alphaCategory, priorityId: S.alphaHigh } });
  assert.equal(t1.status, 201, JSON.stringify(t1.body));
  assert.equal(t1.data.ticket.id, 'TKT-00001');
  assert.equal(t1.data.ticket.departmentId, S.alphaDept, 'category routes to its department');
  assert.ok(t1.data.ticket.responseDueAt, 'SLA due date set because Alpha has the SLA module');
  S.alphaTicket = t1.data.ticket.dbId;

  const t2 = await api('POST', '/tickets', { token: S.betaRequester, body: { title: 'Printer offline', description: 'Office printer on floor 2 is offline.', categoryId: S.betaCategory, priorityId: S.betaPriority } });
  assert.equal(t2.data.ticket.id, 'TKT-00001', 'each organization numbers its own tickets');
  assert.equal(t2.data.ticket.responseDueAt, null, 'no SLA without the module');
  S.betaTicket = t2.data.ticket.dbId;

  const wrongCat = await api('POST', '/tickets', { token: S.betaRequester, body: { title: 'Sneaky', description: 'Using another org category id.', categoryId: S.alphaCategory, priorityId: S.betaPriority } });
  assert.equal(wrongCat.status, 400, 'cannot use another organization\'s category');

  const agentList = await api('GET', '/tickets', { token: S.alphaAgent });
  assert.equal(agentList.data.tickets.length, 1, 'agent sees unassigned tickets in their department');

  const note = await api('POST', `/tickets/${S.alphaTicket}/replies`, { token: S.alphaAgent, body: { message: 'Checking core banking logs', isInternal: true } });
  assert.equal(note.status, 201);
  const reply = await api('POST', `/tickets/${S.alphaTicket}/replies`, { token: S.alphaAgent, body: { message: 'We have unblocked your card.' } });
  assert.equal(reply.status, 201);

  const asRequester = await api('GET', `/tickets/${S.alphaTicket}`, { token: S.alphaRequester });
  assert.equal(asRequester.data.ticket.thread.length, 2, 'requester does not see the internal note');
  assert.ok(asRequester.data.ticket.firstResponseAt, 'first public staff reply recorded');
  const asAgent = await api('GET', `/tickets/${S.alphaTicket}`, { token: S.alphaAgent });
  assert.equal(asAgent.data.ticket.thread.length, 3);

  const requesterNote = await api('POST', `/tickets/${S.alphaTicket}/replies`, { token: S.alphaRequester, body: { message: 'secret', isInternal: true } });
  assert.equal(requesterNote.status, 403);

  const take = await api('PATCH', `/tickets/${S.alphaTicket}/assignment`, { token: S.alphaAgent, body: { agentId: S.alphaAgentId } });
  assert.equal(take.status, 200);
  assert.equal(take.data.ticket.assignedAgentId, S.alphaAgentId);
  const steal = await api('PATCH', `/tickets/${S.alphaTicket}/assignment`, { token: S.alphaAgent, body: { agentId: S.alphaRequesterId } });
  assert.equal(steal.status, 403);
  const badAssign = await api('PATCH', `/tickets/${S.alphaTicket}/assignment`, { token: S.alphaAdmin, body: { agentId: S.alphaRequesterId } });
  assert.equal(badAssign.status, 400, 'requesters cannot be assigned');

  const resolved = await api('PATCH', `/tickets/${S.alphaTicket}/status`, { token: S.alphaAgent, body: { status: 'Resolved' } });
  assert.equal(resolved.data.ticket.status, 'Resolved');
  assert.ok(resolved.data.ticket.resolvedAt);
  const reqStatus = await api('PATCH', `/tickets/${S.alphaTicket}/status`, { token: S.alphaRequester, body: { status: 'Closed' } });
  assert.equal(reqStatus.status, 403);

  const reopen = await api('POST', `/tickets/${S.alphaTicket}/replies`, { token: S.alphaRequester, body: { message: 'Still not working.' } });
  assert.equal(reopen.status, 201);
  const after = await api('GET', `/tickets/${S.alphaTicket}`, { token: S.alphaRequester });
  assert.equal(after.data.ticket.status, 'Open', 'requester reply reopens a resolved ticket');
});

test('tenant isolation: nothing crosses between organizations', async () => {
  for (const [token, label] of [[S.betaAdmin, 'admin'], [S.betaAgent, 'agent'], [S.betaRequester, 'requester']]) {
    const get = await api('GET', `/tickets/${S.alphaTicket}`, { token });
    assert.equal(get.status, 404, `beta ${label} cannot read alpha ticket`);
    const rep = await api('POST', `/tickets/${S.alphaTicket}/replies`, { token, body: { message: 'hello from beta' } });
    assert.equal(rep.status, 404, `beta ${label} cannot reply to alpha ticket`);
    const list = await api('GET', '/tickets', { token });
    assert.ok(list.data.tickets.every((t) => t.dbId !== S.alphaTicket), `beta ${label} list has no alpha tickets`);
  }
  const st = await api('PATCH', `/tickets/${S.alphaTicket}/status`, { token: S.betaAdmin, body: { status: 'Closed' } });
  assert.equal(st.status, 404);
  const asg = await api('PATCH', `/tickets/${S.betaTicket}/assignment`, { token: S.betaAdmin, body: { agentId: S.alphaAgentId } });
  assert.equal(asg.status, 400, 'cannot assign a beta ticket to an alpha agent');

  const agents = await api('GET', '/tickets/agents', { token: S.betaAdmin });
  assert.ok(agents.data.agents.every((a) => a.email.endsWith('@beta.test')));
  const users = await api('PATCH', `/users/${S.alphaAgentId}`, { token: S.betaAdmin, body: { isActive: false } });
  assert.equal(users.status, 404, 'beta admin cannot touch alpha users');

  const requesterOther = await api('GET', '/tickets', { token: S.alphaRequester });
  assert.ok(requesterOther.data.tickets.every((t) => t.requesterId === S.alphaRequesterId));

  const ownerTickets = await api('GET', '/tickets', { token: S.owner });
  assert.equal(ownerTickets.status, 403, 'platform owner does not read tenant tickets through the app');
});

test('suspending an organization locks its members out immediately', async () => {
  const s = await api('PATCH', `/platform/organizations/${S.betaId}`, { token: S.owner, body: { status: 'suspended' } });
  assert.equal(s.status, 200);
  const blocked = await api('GET', '/tickets', { token: S.betaRequester });
  assert.equal(blocked.status, 403);
  const login = await api('POST', '/auth/login', { body: { email: 'staff@beta.test', password: 'staff-pass-123' } });
  assert.equal(login.status, 403);
  await api('PATCH', `/platform/organizations/${S.betaId}`, { token: S.owner, body: { status: 'active' } });
  assert.equal((await api('GET', '/tickets', { token: S.betaRequester })).status, 200);
});

// ---------------------------------------------------------------- Step 4 ----

test('settings: departments, categories, priorities per organization', async () => {
  const dept = await api('POST', '/settings/departments', { token: S.alphaAdmin, body: { name: 'Card Services' } });
  assert.equal(dept.status, 201);
  const dupe = await api('POST', '/settings/departments', { token: S.alphaAdmin, body: { name: 'Card Services' } });
  assert.equal(dupe.status, 409);
  const sameNameOtherOrg = await api('POST', '/settings/departments', { token: S.betaAdmin, body: { name: 'Card Services' } });
  assert.equal(sameNameOtherOrg.status, 201, 'names only need to be unique inside one organization');

  const cat = await api('POST', '/settings/categories', { token: S.alphaAdmin, body: { name: 'ATM', departmentId: dept.data.department.id } });
  assert.equal(cat.data.category.departmentId, dept.data.department.id);
  const crossDept = await api('POST', '/settings/categories', { token: S.betaAdmin, body: { name: 'ATM', departmentId: dept.data.department.id } });
  assert.equal(crossDept.status, 400, 'cannot link to another org\'s department');

  const pr = await api('POST', '/settings/priorities', { token: S.alphaAdmin, body: { name: 'VIP', level: 5, responseMinutes: 5, resolutionMinutes: 60 } });
  assert.equal(pr.status, 201);
  const off = await api('PATCH', `/settings/categories/${cat.data.category.id}`, { token: S.alphaAdmin, body: { isActive: false } });
  assert.equal(off.data.category.isActive, false);
  const ctx = await api('GET', '/settings/context', { token: S.alphaRequester });
  assert.ok(!ctx.data.categories.some((c) => c.name === 'ATM'), 'inactive categories are hidden from requesters');

  const agentTry = await api('POST', '/settings/departments', { token: S.alphaAgent, body: { name: 'Nope' } });
  assert.equal(agentTry.status, 403);
});

// ---------------------------------------------------------------- Step 5 ----

test('modules: SLA and reports are gated per organization', async () => {
  const sla = await api('GET', '/sla/overview', { token: S.alphaAdmin });
  assert.equal(sla.status, 200);
  assert.equal(typeof sla.data.counts.breached, 'number');
  assert.equal((await api('GET', '/sla/overview', { token: S.betaAdmin })).status, 403, 'beta has no SLA module');

  const report = await api('GET', '/reports/summary', { token: S.alphaAdmin });
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.equal(report.data.summary.total, 1);
  assert.ok(report.data.summary.avgFirstResponseMinutes !== undefined);
  assert.ok(report.data.agents.some((a) => a.name === 'Agent Alpha' && a.assigned === 1));
  assert.equal((await api('GET', '/reports/summary', { token: S.alphaAgent })).status, 403, 'reports are for admins');
  assert.equal((await api('GET', '/reports/summary', { token: S.betaAdmin })).status, 403);
  assert.equal((await api('GET', '/reports/summary?from=2026-13-01', { token: S.alphaAdmin })).status, 400);

  const on = await api('PUT', `/platform/organizations/${S.betaId}/modules/reports`, { token: S.owner, body: { enabled: true } });
  assert.deepEqual(on.data.modules, ['reports']);
  const betaReport = await api('GET', '/reports/summary', { token: S.betaAdmin });
  assert.equal(betaReport.data.summary.total, 1, 'beta report counts only beta tickets');
  assert.equal((await api('PUT', `/platform/organizations/${S.betaId}/modules/reports`, { token: S.betaAdmin, body: { enabled: true } })).status, 403, 'only the platform owner switches modules');
});

// ---------------------------------------------------------------- Step 6 ----

test('integrations: API keys create and read tickets for their own org only', async () => {
  const key = await api('POST', '/integrations/api-keys', { token: S.alphaAdmin, body: { name: 'Core banking' } });
  assert.equal(key.status, 201);
  S.alphaKey = key.data.apiKey.key;
  assert.match(S.alphaKey, /^sdk_/);
  const listed = await api('GET', '/integrations/api-keys', { token: S.alphaAdmin });
  assert.ok(!JSON.stringify(listed.body).includes(S.alphaKey), 'full key is never shown again');

  const created = await api('POST', '/v1/tickets', { apiKey: S.alphaKey, body: { requesterEmail: 'customer@outside.test', requesterName: 'Outside Customer', title: 'Transfer failed', description: 'NIP transfer failed but I was debited.', categoryId: S.alphaCategory, priorityId: S.alphaHigh } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.data.ticket.source, 'api');
  assert.equal(created.data.ticket.id, 'TKT-00002');

  const got = await api('GET', '/v1/tickets/TKT-00002', { apiKey: S.alphaKey });
  assert.equal(got.data.ticket.title, 'Transfer failed');
  const internalLeak = await api('GET', '/v1/tickets/TKT-00001', { apiKey: S.alphaKey });
  assert.ok(!JSON.stringify(internalLeak.body).includes('core banking logs'), 'API never returns internal notes');

  const list = await api('GET', '/v1/tickets', { apiKey: S.alphaKey });
  assert.equal(list.data.tickets.length, 2);

  const betaTry = await api('POST', '/integrations/api-keys', { token: S.betaAdmin, body: { name: 'x' } });
  assert.equal(betaTry.status, 403, 'beta has no integrations module');

  const otherOrgCategory = await api('POST', '/v1/tickets', { apiKey: S.alphaKey, body: { requesterEmail: 'c2@outside.test', requesterName: 'C Two', title: 'Wrong cat', description: 'Using beta category id here.', categoryId: S.betaCategory, priorityId: S.alphaHigh } });
  assert.equal(otherOrgCategory.status, 400);
  const otherOrgUser = await api('POST', '/v1/tickets', { apiKey: S.alphaKey, body: { requesterEmail: 'staff@beta.test', requesterName: 'X', title: 'Hijack', description: 'Trying to file as a beta user.', categoryId: S.alphaCategory, priorityId: S.alphaHigh } });
  assert.equal(otherOrgUser.status, 409);

  await api('DELETE', `/integrations/api-keys/${key.data.apiKey.id}`, { token: S.alphaAdmin });
  assert.equal((await api('GET', '/v1/tickets', { apiKey: S.alphaKey })).status, 401, 'revoked key stops working');
  assert.equal((await api('GET', '/v1/tickets', { apiKey: 'sdk_nonsense' })).status, 401);
});

test('integrations: webhooks are signed and delivered', async () => {
  const hook = await api('POST', '/integrations/webhooks', { token: S.alphaAdmin, body: { url: receiverUrl, events: ['ticket.created', 'ticket.status_changed'] } });
  assert.equal(hook.status, 201, JSON.stringify(hook.body));
  const secret = hook.data.webhook.secret;
  assert.match(secret, /^whsec_/);

  const bad = await api('POST', '/integrations/webhooks', { token: S.alphaAdmin, body: { url: receiverUrl, events: ['ticket.deleted'] } });
  assert.equal(bad.status, 400);

  const test1 = await api('POST', `/integrations/webhooks/${hook.data.webhook.id}/test`, { token: S.alphaAdmin });
  assert.equal(test1.data.result.success, true);

  await api('POST', '/tickets', { token: S.alphaRequester, body: { title: 'Mobile app crash', description: 'App crashes on login screen.', categoryId: S.alphaCategory, priorityId: S.alphaHigh } });
  await wait(300);
  const created = received.find((r) => r.body.event === 'ticket.created');
  assert.ok(created, 'ticket.created delivered');
  assert.equal(created.body.data.title, 'Mobile app crash');
  const expected = crypto.createHmac('sha256', secret).update(`${created.headers['x-supportdesk-timestamp']}.${created.raw}`).digest('hex');
  assert.equal(created.headers['x-supportdesk-signature'], `sha256=${expected}`, 'signature verifies with the secret');

  const deliveries = await api('GET', `/integrations/webhooks/${hook.data.webhook.id}/deliveries`, { token: S.alphaAdmin });
  assert.ok(deliveries.data.deliveries.length >= 2);

  const before = received.length;
  await api('POST', '/tickets', { token: S.betaRequester, body: { title: 'Beta event', description: 'Should not reach the alpha hook.', categoryId: S.betaCategory, priorityId: S.betaPriority } });
  await wait(300);
  assert.equal(received.length, before, 'other organizations\' events never reach this hook');
});

// ---------------------------------------------------------------- Step 7 ----

test('branding: public org page, profile update and subdomain CORS', async () => {
  const bad = await api('PATCH', '/settings/organization', { token: S.alphaAdmin, body: { primaryColor: 'red' } });
  assert.equal(bad.status, 400);
  const httpLogo = await api('PATCH', '/settings/organization', { token: S.alphaAdmin, body: { logoUrl: 'http://insecure.test/logo.png' } });
  assert.equal(httpLogo.status, 400);
  const ok = await api('PATCH', '/settings/organization', { token: S.alphaAdmin, body: { primaryColor: '#E30613', logoUrl: 'https://cdn.alpha.test/logo.png', supportEmail: 'help@alpha.test' } });
  assert.equal(ok.data.organization.primaryColor, '#e30613');

  const pub = await api('GET', '/public/organizations/alpha');
  assert.deepEqual(Object.keys(pub.data.organization).sort(), ['allowSelfSignup', 'logoUrl', 'name', 'primaryColor', 'slug']);
  assert.equal(pub.data.organization.primaryColor, '#e30613');
  assert.equal((await api('GET', '/public/organizations/nope')).status, 404);

  const sub = await api('GET', '/health', { origin: 'https://alpha.supportdesk.test' });
  assert.equal(sub.headers.get('access-control-allow-origin'), 'https://alpha.supportdesk.test');
  const evil = await api('GET', '/health', { origin: 'https://alpha.supportdesk.test.evil.com' });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
});

test('admin safety rails', async () => {
  const me = await api('GET', '/auth/me', { token: S.alphaAdmin });
  const selfDemote = await api('PATCH', `/users/${me.data.user.id}`, { token: S.alphaAdmin, body: { role: 'agent' } });
  assert.equal(selfDemote.status, 400);
  const deact = await api('PATCH', `/users/${S.alphaAgentId}`, { token: S.alphaAdmin, body: { isActive: false } });
  assert.equal(deact.status, 200);
  assert.equal((await api('GET', '/tickets', { token: S.alphaAgent })).status, 401, 'deactivated user is signed out');
  const t = await api('GET', `/tickets/${S.alphaTicket}`, { token: S.alphaAdmin });
  assert.equal(t.data.ticket.assignedAgentId, null, 'their open tickets are released');
});
