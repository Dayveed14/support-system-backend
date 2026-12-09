import { withTransaction } from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { cleanEmail, cleanId, cleanString } from '../utils/validate.js';
import * as ticketModel from '../models/ticket.model.js';
import * as replyModel from '../models/reply.model.js';
import * as organizationModel from '../models/organization.model.js';
import * as categoryModel from '../models/category.model.js';
import * as priorityModel from '../models/priority.model.js';
import * as departmentModel from '../models/department.model.js';
import * as userModel from '../models/user.model.js';
import * as moduleModel from '../models/module.model.js';
import * as slaService from './sla.service.js';
import * as webhookService from './webhook.service.js';

export const STATUSES = ['Open', 'Pending', 'Resolved', 'Closed'];
const isStaff = (user) => ['admin', 'agent'].includes(user.role);

// Which tickets this member may see inside their organization
export function scopeFor(user) {
  if (user.role === 'admin') return { type: 'all' };
  if (user.role === 'agent') return { type: 'agent', userId: user.id, departmentId: user.departmentId };
  return { type: 'requester', userId: user.id };
}

// Compact shape sent to webhooks and the public API
const publicTicket = (t) => ({
  id: t.id, number: t.number, title: t.title, status: t.status, priority: t.priority, category: t.category,
  department: t.departmentName, requester: { name: t.requesterName, email: t.requesterEmail },
  assignedAgent: t.assignedAgentName, source: t.source, createdAt: t.createdAt, updatedAt: t.updatedAt,
});

async function withThreads(orgId, tickets, { includeInternal }) {
  const slaOn = await moduleModel.isEnabled(orgId, 'sla');
  const replies = await replyModel.listForTickets(orgId, tickets.map((t) => t.dbId), { includeInternal });
  const byTicket = new Map();
  for (const reply of replies) {
    if (!byTicket.has(reply.ticketId)) byTicket.set(reply.ticketId, []);
    byTicket.get(reply.ticketId).push(reply);
  }
  return tickets.map((t) => ({
    ...t,
    sla: slaOn ? slaService.slaStatus(t) : null,
    thread: [
      { id: `initial-${t.dbId}`, authorId: t.requesterId, authorName: t.requesterName, role: 'requester', message: t.description, isInternal: false, timestamp: t.createdAt },
      ...(byTicket.get(t.dbId) || []),
    ],
  }));
}

export async function listTickets(orgId, user, { status } = {}) {
  if (status !== undefined && !STATUSES.includes(status)) throw new ApiError(400, 'Choose a valid status filter.');
  const tickets = await ticketModel.list(orgId, scopeFor(user), { status });
  return withThreads(orgId, tickets, { includeInternal: isStaff(user) });
}

async function loadAccessible(orgId, ticketId, user) {
  const ticket = await ticketModel.findById(orgId, cleanId(ticketId, 'ticket ID'), scopeFor(user));
  // Not found and not allowed look the same, so ticket IDs from other orgs reveal nothing
  if (!ticket) throw new ApiError(404, 'Ticket not found.');
  return ticket;
}

export async function getTicket(orgId, ticketId, user) {
  const ticket = await loadAccessible(orgId, ticketId, user);
  return (await withThreads(orgId, [ticket], { includeInternal: isStaff(user) }))[0];
}

/**
 * Shared by the web app and the public API.
 * categoryId decides the department (when the category has one), priorityId decides SLA targets.
 */
async function createForRequester(orgId, requesterId, { title, description, categoryId, priorityId, departmentId, source }) {
  const cleanTitle = cleanString(title, 'Title', { min: 4, max: 180 });
  const cleanDescription = cleanString(description, 'Description', { min: 10, max: 10000 });

  const category = await categoryModel.findById(orgId, cleanId(categoryId, 'category'));
  if (!category?.isActive) throw new ApiError(400, 'Choose a valid ticket category.');
  const priority = await priorityModel.findById(orgId, cleanId(priorityId, 'priority'));
  if (!priority?.isActive) throw new ApiError(400, 'Choose a valid ticket priority.');

  let deptId = category.departmentId;
  const chosenDept = cleanId(departmentId, 'department', { required: false });
  if (!deptId && chosenDept) {
    const dept = await departmentModel.findById(orgId, chosenDept);
    if (!dept?.isActive) throw new ApiError(400, 'Choose a valid department.');
    deptId = dept.id;
  }

  const now = new Date();
  const due = await slaService.computeDueDates(orgId, priority, now);
  const id = await withTransaction(async (connection) => {
    const ticketNumber = await organizationModel.nextTicketNumber(orgId, connection);
    return ticketModel.create(orgId, {
      ticketNumber, requesterId, departmentId: deptId, categoryId: category.id, priorityId: priority.id,
      title: cleanTitle, description: cleanDescription, source, ...due,
    }, connection);
  });
  const ticket = await ticketModel.findById(orgId, id);
  webhookService.emit(orgId, 'ticket.created', publicTicket(ticket));
  return ticket;
}

export async function createTicket(orgId, body, user) {
  const ticket = await createForRequester(orgId, user.id, { ...body, source: 'web' });
  return (await withThreads(orgId, [ticket], { includeInternal: isStaff(user) }))[0];
}

export async function addReply(orgId, ticketId, { message, isInternal }, user) {
  const cleanMessage = cleanString(message, 'Reply', { max: 5000 });
  const internal = isInternal === true;
  if (internal && !isStaff(user)) throw new ApiError(403, 'Only support staff can add internal notes.');
  const ticket = await loadAccessible(orgId, ticketId, user);
  if (ticket.status === 'Closed') throw new ApiError(400, 'Closed tickets cannot receive replies.');

  const replyId = await replyModel.create(orgId, { ticketId: ticket.dbId, userId: user.id, message: cleanMessage, isInternal: internal });

  const changes = {};
  // First public reply from staff stops the SLA response clock
  if (isStaff(user) && !internal && !ticket.firstResponseAt) changes.firstResponseAt = new Date();
  // A requester replying to a resolved ticket reopens it
  if (!isStaff(user) && ticket.status === 'Resolved') { changes.status = 'Open'; changes.resolvedAt = null; }
  await ticketModel.update(orgId, ticket.dbId, changes);

  const reply = await replyModel.findById(orgId, replyId);
  if (!internal) {
    webhookService.emit(orgId, 'ticket.replied', { ticket: publicTicket(ticket), reply: { author: reply.authorName, role: reply.role, message: reply.message, createdAt: reply.timestamp } });
    if (changes.status) webhookService.emit(orgId, 'ticket.status_changed', { ticket: publicTicket({ ...ticket, status: changes.status }), from: ticket.status, to: changes.status });
  }
  return reply;
}

export async function updateStatus(orgId, ticketId, status, user) {
  if (!STATUSES.includes(status)) throw new ApiError(400, 'Choose a valid ticket status.');
  if (!isStaff(user)) throw new ApiError(403, 'Only support staff can update ticket status.');
  const ticket = await loadAccessible(orgId, ticketId, user);
  if (ticket.status === status) return getTicket(orgId, ticket.dbId, user);

  const changes = { status };
  if (['Resolved', 'Closed'].includes(status) && !ticket.resolvedAt) changes.resolvedAt = new Date();
  if (['Open', 'Pending'].includes(status)) changes.resolvedAt = null;
  // An agent who moves an unassigned ticket forward takes ownership of it
  if (user.role === 'agent' && ticket.assignedAgentId == null) changes.assignedAgentId = user.id;
  await ticketModel.update(orgId, ticket.dbId, changes);

  const updated = await ticketModel.findById(orgId, ticket.dbId);
  webhookService.emit(orgId, 'ticket.status_changed', { ticket: publicTicket(updated), from: ticket.status, to: status });
  return getTicket(orgId, ticket.dbId, user);
}

/**
 * Admins assign anyone on the support team (or unassign).
 * Agents can only take an unassigned ticket for themselves, or hand back their own.
 */
export async function assignAgent(orgId, ticketId, agentId, user) {
  if (!isStaff(user)) throw new ApiError(403, 'Only support staff can assign tickets.');
  const ticket = await loadAccessible(orgId, ticketId, user);
  const targetId = cleanId(agentId, 'agent', { required: false });

  if (user.role === 'agent') {
    const takingIt = targetId === user.id && ticket.assignedAgentId == null;
    const handingBack = targetId === null && ticket.assignedAgentId === user.id;
    if (!takingIt && !handingBack) throw new ApiError(403, 'Agents can only take unassigned tickets or hand back their own.');
  }
  if (targetId) {
    const agent = await userModel.findById(orgId, targetId);
    if (!agent || !agent.isActive || !['agent', 'admin'].includes(agent.role)) {
      throw new ApiError(400, 'The selected user is not an active member of the support team.');
    }
  }
  await ticketModel.update(orgId, ticket.dbId, { assignedAgentId: targetId });
  const updated = await ticketModel.findById(orgId, ticket.dbId);
  webhookService.emit(orgId, 'ticket.assigned', publicTicket(updated));
  return getTicket(orgId, ticket.dbId, user);
}

export async function listAgents(orgId, user) {
  if (!isStaff(user)) throw new ApiError(403, 'Only support staff can view the agent directory.');
  return (await userModel.list(orgId, { roles: ['agent', 'admin'] }))
    .filter((u) => u.isActive)
    .map(({ id, name, email, role, departmentId, departmentName }) => ({ id, name, email, role, departmentId, departmentName }));
}

// --- Public API (step 6): organizations create and read tickets from their own systems ---

export async function apiListTickets(orgId, { status }) {
  if (status !== undefined && !STATUSES.includes(status)) throw new ApiError(400, 'Choose a valid status filter.');
  return (await ticketModel.list(orgId, { type: 'all' }, { status, limit: 200 })).map(publicTicket);
}

export async function apiGetTicket(orgId, number) {
  const n = cleanId(String(number).replace(/^TKT-/i, ''), 'ticket number');
  const ticket = await ticketModel.findByNumber(orgId, n);
  if (!ticket) throw new ApiError(404, 'Ticket not found.');
  const [full] = await withThreads(orgId, [ticket], { includeInternal: false });
  return { ...publicTicket(full), thread: full.thread.map(({ authorName, role, message, timestamp }) => ({ author: authorName, role, message, createdAt: timestamp })) };
}

/**
 * The requester is matched by email inside this organization.
 * Unknown emails get a requester account with no password; an admin can invite them later.
 */
export async function apiCreateTicket(orgId, { requesterEmail, requesterName, title, description, categoryId, priorityId }) {
  const email = cleanEmail(requesterEmail, 'Requester email');
  let requester = await userModel.findByEmail(orgId, email);
  if (!requester) {
    if (await userModel.emailExists(email)) throw new ApiError(409, 'That email belongs to an account in another organization.');
    const name = cleanString(requesterName, 'Requester name', { min: 2, max: 100 });
    const id = await userModel.create(orgId, { name, email, passwordHash: null, role: 'requester' });
    requester = { id };
  }
  const ticket = await createForRequester(orgId, Number(requester.id), { title, description, categoryId, priorityId, source: 'api' });
  return publicTicket(ticket);
}
