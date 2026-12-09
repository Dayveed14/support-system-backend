import * as slaService from '../services/sla.service.js';
import { scopeFor } from '../services/ticket.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const overview = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await slaService.overview(req.orgId, scopeFor(req.user)) });
});
