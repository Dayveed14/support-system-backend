import * as integrationService from '../services/integration.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const listApiKeys = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { apiKeys: await integrationService.listApiKeys(req.orgId) } });
});
export const createApiKey = asyncHandler(async (req, res) => {
  const apiKey = await integrationService.createApiKey(req.orgId, req.body || {}, req.user);
  res.status(201).json({ success: true, message: 'Copy this key now. It will not be shown again.', data: { apiKey } });
});
export const revokeApiKey = asyncHandler(async (req, res) => {
  await integrationService.revokeApiKey(req.orgId, req.params.id);
  res.json({ success: true, message: 'API key revoked.' });
});

export const listWebhooks = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { webhooks: await integrationService.listWebhooks(req.orgId), events: integrationService.listEvents() } });
});
export const createWebhook = asyncHandler(async (req, res) => {
  const webhook = await integrationService.createWebhook(req.orgId, req.body || {});
  res.status(201).json({ success: true, message: 'Copy the signing secret now. It will not be shown again.', data: { webhook } });
});
export const updateWebhook = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { webhook: await integrationService.updateWebhook(req.orgId, req.params.id, req.body || {}) } });
});
export const deleteWebhook = asyncHandler(async (req, res) => {
  await integrationService.deleteWebhook(req.orgId, req.params.id);
  res.json({ success: true, message: 'Webhook deleted.' });
});
export const testWebhook = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { result: await integrationService.testWebhook(req.orgId, req.params.id) } });
});
export const listDeliveries = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { deliveries: await integrationService.listDeliveries(req.orgId, req.params.id) } });
});
