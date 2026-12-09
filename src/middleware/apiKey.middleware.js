import ApiError from '../utils/ApiError.js';
import { sha256 } from '../utils/crypto.js';
import * as apiKeyModel from '../models/apiKey.model.js';

// Authenticates an organization's own systems via the X-Api-Key header.
// The key alone identifies the tenant; sets req.orgId and req.apiKeyId.
export async function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'];
  if (typeof key !== 'string' || !key.startsWith('sdk_')) {
    return next(new ApiError(401, 'A valid X-Api-Key header is required.'));
  }
  try {
    const row = await apiKeyModel.findActiveByHash(sha256(key));
    if (!row) return next(new ApiError(401, 'Invalid or revoked API key.'));
    if (row.org_status !== 'active') return next(new ApiError(403, 'This organization has been suspended.'));
    req.orgId = Number(row.organization_id);
    req.apiKeyId = Number(row.id);
    apiKeyModel.touch(req.orgId, req.apiKeyId).catch(() => {});
    return next();
  } catch (error) {
    return next(error);
  }
}
