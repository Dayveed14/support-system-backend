import * as moduleModel from '../models/module.model.js';
import * as ticketModel from '../models/ticket.model.js';

const addMinutes = (date, minutes) => (minutes ? new Date(date.getTime() + minutes * 60000) : null);

// Due dates are only set when the organization has the SLA module switched on
export async function computeDueDates(orgId, priority, createdAt = new Date()) {
  if (!priority || !(await moduleModel.isEnabled(orgId, 'sla'))) return { responseDueAt: null, resolutionDueAt: null };
  return {
    responseDueAt: addMinutes(createdAt, priority.responseMinutes),
    resolutionDueAt: addMinutes(createdAt, priority.resolutionMinutes),
  };
}

/**
 * state per target: met | breached | at_risk | on_track | none
 * at_risk = less than 25% of the window (or under 30 minutes) remains
 */
function targetState(createdAt, dueAt, doneAt, now) {
  if (!dueAt) return 'none';
  const due = new Date(dueAt);
  if (doneAt) return new Date(doneAt) <= due ? 'met' : 'breached';
  if (now > due) return 'breached';
  const windowMs = due - new Date(createdAt);
  const left = due - now;
  return left < Math.max(windowMs * 0.25, 30 * 60000) ? 'at_risk' : 'on_track';
}

export function slaStatus(ticket, now = new Date()) {
  const done = ['Resolved', 'Closed'].includes(ticket.status);
  return {
    response: targetState(ticket.createdAt, ticket.responseDueAt, ticket.firstResponseAt, now),
    resolution: targetState(ticket.createdAt, ticket.resolutionDueAt, ticket.resolvedAt || (done ? ticket.updatedAt : null), now),
  };
}

// Open work that is breached or about to breach, most urgent first
export async function overview(orgId, scope) {
  const tickets = (await ticketModel.list(orgId, scope))
    .filter((t) => ['Open', 'Pending'].includes(t.status))
    .map((t) => ({ ...t, sla: slaStatus(t) }));
  const rank = { breached: 0, at_risk: 1, on_track: 2, met: 3, none: 4 };
  const worst = (t) => Math.min(rank[t.sla.response], rank[t.sla.resolution]);
  const flagged = tickets.filter((t) => worst(t) <= 1).sort((a, b) => worst(a) - worst(b));
  return {
    counts: {
      breached: tickets.filter((t) => worst(t) === 0).length,
      atRisk: tickets.filter((t) => worst(t) === 1).length,
      onTrack: tickets.filter((t) => worst(t) >= 2).length,
    },
    tickets: flagged.map(({ id, dbId, title, priority, status, assignedAgentName, responseDueAt, resolutionDueAt, sla }) => ({
      id, dbId, title, priority, status, assignedAgentName, responseDueAt, resolutionDueAt, sla,
    })),
  };
}
