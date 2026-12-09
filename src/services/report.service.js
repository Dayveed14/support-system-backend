import ApiError from '../utils/ApiError.js';
import * as reportModel from '../models/report.model.js';

const DAY = 24 * 3600 * 1000;

function parseRange({ from, to }) {
  const end = to ? new Date(`${to}T00:00:00Z`) : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const start = from ? new Date(`${from}T00:00:00Z`) : new Date(end.getTime() - 29 * DAY);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new ApiError(400, 'Dates must look like 2026-12-31.');
  if (start > end) throw new ApiError(400, 'The start date must be before the end date.');
  if (end - start > 366 * DAY) throw new ApiError(400, 'Reports can cover at most one year.');
  // `to` is inclusive, so the query runs until the start of the next day
  return { start, endExclusive: new Date(end.getTime() + DAY), from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export async function buildReport(orgId, query) {
  const { start, endExclusive, from, to } = parseRange(query);
  const [summary, byCategory, byDepartment, byPriority, perDay, agents] = await Promise.all([
    reportModel.summary(orgId, start, endExclusive),
    reportModel.countBy(orgId, 'category', start, endExclusive),
    reportModel.countBy(orgId, 'department', start, endExclusive),
    reportModel.countBy(orgId, 'priority', start, endExclusive),
    reportModel.perDay(orgId, start, endExclusive),
    reportModel.agentWorkload(orgId, start, endExclusive),
  ]);
  return { range: { from, to }, summary, byCategory, byDepartment, byPriority, perDay, agents };
}
