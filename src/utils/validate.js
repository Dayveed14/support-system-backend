import ApiError from './ApiError.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function cleanString(value, field, { min = 1, max = 255, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `${field} is required.`);
    return null;
  }
  if (typeof value !== 'string') throw new ApiError(400, `${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new ApiError(400, `${field} must be between ${min} and ${max} characters.`);
  }
  return trimmed;
}

export function cleanEmail(value, field = 'Email') {
  const email = cleanString(value, field, { max: 190 }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ApiError(400, `Enter a valid ${field.toLowerCase()}.`);
  return email;
}

export function cleanId(value, field = 'ID', { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `${field} is required.`);
    return null;
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new ApiError(400, `Invalid ${field}.`);
  return id;
}

export function cleanBool(value, field) {
  if (typeof value !== 'boolean') throw new ApiError(400, `${field} must be true or false.`);
  return value;
}

export function cleanPositiveInt(value, field, { required = false, max = 525600 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `${field} is required.`);
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new ApiError(400, `${field} must be a whole number between 1 and ${max}.`);
  return n;
}

export function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 72) {
    throw new ApiError(400, 'Password must be between 8 and 72 characters.');
  }
  return value;
}
