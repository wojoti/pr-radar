const RATE_LIMIT_TEXT = /rate limit/i;
const SECONDARY_TEXT = /secondary|abuse/i;

function parseJson(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '' || trimmed[0] === '<') return { json: null, html: trimmed[0] === '<' };
  try {
    return { json: JSON.parse(trimmed), html: false };
  } catch (e) {
    return { json: null, html: false };
  }
}

function toErrors(json) {
  const list = Array.isArray(json?.errors) ? json.errors : [];
  const errors = list.map((e) => ({
    message: String(e?.message ?? ''),
    type: e?.type ?? e?.extensions?.code ?? null,
    path: Array.isArray(e?.path) ? e.path : null,
  }));
  if (errors.length === 0 && typeof json?.message === 'string') {
    errors.push({ message: json.message, type: null, path: null });
  }
  return errors;
}

function rateLimitFrom(json, headers) {
  const rl = json?.data?.rateLimit;
  if (rl && typeof rl === 'object') {
    return {
      cost: rl.cost ?? null,
      remaining: rl.remaining ?? null,
      resetAt: rl.resetAt ?? null,
      limit: rl.limit ?? null,
    };
  }
  const remaining = Number.parseInt(headers['x-ratelimit-remaining'], 10);
  const reset = Number.parseInt(headers['x-ratelimit-reset'], 10);
  if (Number.isFinite(remaining) && Number.isFinite(reset)) {
    const limit = Number.parseInt(headers['x-ratelimit-limit'], 10);
    return {
      cost: null,
      remaining,
      resetAt: new Date(reset * 1000).toISOString(),
      limit: Number.isFinite(limit) ? limit : null,
    };
  }
  return null;
}

function retryAfterFrom(headers) {
  const n = Number.parseInt(headers['retry-after'], 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function classifyResponse({ status, headers = {}, body }) {
  const result = (kind, extra = {}) =>
    Object.assign({ kind, data: null, errors: [], rateLimit: null, retryAfterSec: null }, extra);
  const code = Number(status) || 0;
  if (code === 0) return result('network');

  const { json, html } = parseJson(body);
  const errors = toErrors(json);
  const retryAfterSec = retryAfterFrom(headers);
  const rateLimit = rateLimitFrom(json, headers);
  const message = errors.map((e) => e.message).join(' ');

  if (code === 401) return result('auth', { errors, rateLimit });
  if (code === 403 || code === 429) {
    if (retryAfterSec !== null || code === 429 || SECONDARY_TEXT.test(message)) {
      return result('secondary', { errors, rateLimit, retryAfterSec });
    }
    if (RATE_LIMIT_TEXT.test(message) || headers['x-ratelimit-remaining'] === '0') {
      return result('rateLimit', { errors, rateLimit });
    }
    return result('auth', { errors, rateLimit });
  }
  if (code >= 500) return result('server', { errors, rateLimit });
  if (html || json === null || typeof json !== 'object') return result('html');
  if (code >= 400) return result('server', { errors, rateLimit });

  if (errors.some((e) => e.type === 'RATE_LIMITED')) {
    return result('rateLimit', { errors, rateLimit, data: json.data ?? null });
  }
  if (errors.length > 0) {
    return result('graphql', { errors, rateLimit, data: json.data ?? null });
  }
  return result('ok', { data: json.data ?? null, rateLimit });
}
