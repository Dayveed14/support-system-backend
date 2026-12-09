import ApiError from '../utils/ApiError.js';
import { encrypt, randomToken, sha256 } from '../utils/crypto.js';
import { cleanBool, cleanId, cleanString } from '../utils/validate.js';
import * as apiKeyModel from '../models/apiKey.model.js';
import * as webhookModel from '../models/webhook.model.js';
import { WEBHOOK_EVENTS, assertSafeUrl, deliver } from './webhook.service.js';

// --- API keys -------------------------------------------------------------------

export const listApiKeys = (orgId) => apiKeyModel.list(orgId);

// The full key is shown once; only its SHA-256 hash is stored
export async function createApiKey(orgId, { name }, user) {
  const cleanName = cleanString(name, 'Key name', { max: 100 });
  const key = `sdk_${randomToken(30)}`;
  const id = await apiKeyModel.create(orgId, { name: cleanName, keyPrefix: key.slice(0, 12), keyHash: sha256(key), createdBy: user.id });
  return { id, name: cleanName, keyPrefix: key.slice(0, 12), key };
}

export async function revokeApiKey(orgId, id) {
  if (!(await apiKeyModel.revoke(orgId, cleanId(id, 'API key')))) throw new ApiError(404, 'Active API key not found.');
}

// --- Webhooks -------------------------------------------------------------------

function cleanEvents(events) {
  if (!Array.isArray(events) || !events.length) throw new ApiError(400, `Choose at least one event: ${WEBHOOK_EVENTS.join(', ')}`);
  const unknown = events.filter((event) => !WEBHOOK_EVENTS.includes(event));
  if (unknown.length) throw new ApiError(400, `Unknown events: ${unknown.join(', ')}`);
  return [...new Set(events)];
}

export const listWebhooks = (orgId) => webhookModel.list(orgId);

// The signing secret is shown once and stored encrypted so deliveries can be signed
export async function createWebhook(orgId, { url, events }) {
  const cleanUrl = cleanString(url, 'Webhook URL', { max: 500 });
  await assertSafeUrl(cleanUrl);
  const secret = `whsec_${randomToken(24)}`;
  const id = await webhookModel.create(orgId, { url: cleanUrl, events: cleanEvents(events), secretEncrypted: encrypt(secret) });
  const webhook = await webhookModel.findById(orgId, id);
  delete webhook.secretEncrypted;
  return { ...webhook, secret };
}

export async function updateWebhook(orgId, id, { url, events, isActive }) {
  const hookId = cleanId(id, 'webhook');
  if (!(await webhookModel.findById(orgId, hookId))) throw new ApiError(404, 'Webhook not found.');
  const changes = {};
  if (url !== undefined) {
    changes.url = cleanString(url, 'Webhook URL', { max: 500 });
    await assertSafeUrl(changes.url);
  }
  if (events !== undefined) changes.events = cleanEvents(events);
  if (isActive !== undefined) changes.isActive = cleanBool(isActive, 'isActive');
  await webhookModel.update(orgId, hookId, changes);
  const webhook = await webhookModel.findById(orgId, hookId);
  delete webhook.secretEncrypted;
  return webhook;
}

export async function deleteWebhook(orgId, id) {
  if (!(await webhookModel.remove(orgId, cleanId(id, 'webhook')))) throw new ApiError(404, 'Webhook not found.');
}

export async function testWebhook(orgId, id) {
  const hook = await webhookModel.findById(orgId, cleanId(id, 'webhook'));
  if (!hook) throw new ApiError(404, 'Webhook not found.');
  return deliver(orgId, hook, 'ping', { message: 'Test delivery from SupportDesk.' });
}

export async function listDeliveries(orgId, id) {
  const hookId = cleanId(id, 'webhook');
  if (!(await webhookModel.findById(orgId, hookId))) throw new ApiError(404, 'Webhook not found.');
  return webhookModel.listDeliveries(orgId, hookId);
}

export const listEvents = () => WEBHOOK_EVENTS;
