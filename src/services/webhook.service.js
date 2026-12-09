import dns from 'node:dns/promises';
import net from 'node:net';
import { env } from '../config/env.js';
import ApiError from '../utils/ApiError.js';
import { decrypt, hmacSha256 } from '../utils/crypto.js';
import * as webhookModel from '../models/webhook.model.js';
import * as moduleModel from '../models/module.model.js';

export const WEBHOOK_EVENTS = ['ticket.created', 'ticket.replied', 'ticket.status_changed', 'ticket.assigned'];

// --- Protection against webhooks pointed at internal addresses (SSRF) -------

function isPrivateIPv4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateIPv4(lower.slice(7));
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

// Local development may post to localhost; production may not
const allowPrivateTargets = () => env.nodeEnv !== 'production' && process.env.WEBHOOKS_ALLOW_PRIVATE === 'true';

export async function assertSafeUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new ApiError(400, 'Webhook URL must be a full address, e.g. https://example.com/hooks/supportdesk'); }
  const httpsOnly = env.nodeEnv === 'production';
  if (!(url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:'))) {
    throw new ApiError(400, httpsOnly ? 'Webhook URL must use https://' : 'Webhook URL must use http:// or https://');
  }
  if (url.username || url.password) throw new ApiError(400, 'Webhook URL must not contain a username or password.');
  if (allowPrivateTargets()) return url;
  let addresses;
  try {
    addresses = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true });
  } catch {
    throw new ApiError(400, 'Webhook host could not be found.');
  }
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new ApiError(400, 'Webhook URL must point to a public internet address.');
  }
  return url;
}

// --- Delivery ------------------------------------------------------------------

/**
 * POSTs {event, occurredAt, data} to the hook. Receivers verify with:
 *   expected = HMAC_SHA256(secret, `${X-SupportDesk-Timestamp}.${rawBody}`)
 *   X-SupportDesk-Signature === `sha256=${expected}`
 */
export async function deliver(orgId, hook, event, data) {
  const body = JSON.stringify({ event, occurredAt: new Date().toISOString(), data });
  const timestamp = String(Math.floor(Date.now() / 1000));
  let statusCode = null;
  let error = null;
  try {
    await assertSafeUrl(hook.url);
    const secret = decrypt(hook.secretEncrypted);
    const response = await fetch(hook.url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SupportDesk-Webhooks/1.0',
        'X-SupportDesk-Event': event,
        'X-SupportDesk-Timestamp': timestamp,
        'X-SupportDesk-Signature': `sha256=${hmacSha256(secret, `${timestamp}.${body}`)}`,
      },
      body,
    });
    statusCode = response.status;
    if (!response.ok) error = `Receiver answered ${response.status}`;
  } catch (err) {
    error = err.message || 'Delivery failed';
  }
  const success = !error;
  await webhookModel.logDelivery(orgId, { webhookId: hook.id, event, statusCode, success, error }).catch(() => {});
  return { success, statusCode, error };
}

// Fire-and-forget: a slow or broken receiver never blocks or fails the request that caused the event
export function emit(orgId, event, data) {
  (async () => {
    if (!(await moduleModel.isEnabled(orgId, 'integrations'))) return;
    const hooks = await webhookModel.listForEvent(orgId, event);
    await Promise.all(hooks.map((hook) => deliver(orgId, hook, event, data)));
  })().catch((err) => {
    if (env.nodeEnv !== 'production') console.error('Webhook emit failed:', err.message);
  });
}
