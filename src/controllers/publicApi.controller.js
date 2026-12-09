import * as ticketService from '../services/ticket.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// Called by an organization's own systems with an API key (req.orgId set by requireApiKey)
export const listTickets = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { tickets: await ticketService.apiListTickets(req.orgId, { status: req.query.status }) } });
});

export const getTicket = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { ticket: await ticketService.apiGetTicket(req.orgId, req.params.number) } });
});

export const createTicket = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: { ticket: await ticketService.apiCreateTicket(req.orgId, req.body || {}) } });
});
