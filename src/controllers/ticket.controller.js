import * as ticketService from '../services/ticket.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { tickets: await ticketService.listTickets(req.orgId, req.user, { status: req.query.status }) } });
});

export const get = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { ticket: await ticketService.getTicket(req.orgId, req.params.ticketId, req.user) } });
});

export const create = asyncHandler(async (req, res) => {
  const ticket = await ticketService.createTicket(req.orgId, req.body || {}, req.user);
  res.status(201).json({ success: true, message: 'Ticket created successfully.', data: { ticket } });
});

export const agents = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { agents: await ticketService.listAgents(req.orgId, req.user) } });
});

export const reply = asyncHandler(async (req, res) => {
  const reply = await ticketService.addReply(req.orgId, req.params.ticketId, req.body || {}, req.user);
  res.status(201).json({ success: true, message: 'Reply added.', data: { reply } });
});

export const updateStatus = asyncHandler(async (req, res) => {
  const ticket = await ticketService.updateStatus(req.orgId, req.params.ticketId, req.body?.status, req.user);
  res.json({ success: true, message: 'Ticket status updated.', data: { ticket } });
});

export const assign = asyncHandler(async (req, res) => {
  const ticket = await ticketService.assignAgent(req.orgId, req.params.ticketId, req.body?.agentId ?? null, req.user);
  res.json({ success: true, message: 'Ticket assignment updated.', data: { ticket } });
});
