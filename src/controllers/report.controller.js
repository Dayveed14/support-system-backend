import * as reportService from '../services/report.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const summary = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await reportService.buildReport(req.orgId, { from: req.query.from, to: req.query.to }) });
});
