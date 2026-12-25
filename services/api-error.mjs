/**
 * How a failed answer from Keystone becomes the fields of an ApiError. Every error body looks like
 * `{ statusCode, code, message, reason?, context?, requestId, details }` (keystone-backend src/common/filters/http-exception.filter.ts).
 * Plain JavaScript so it can be tested with sample responses; services/api.ts builds the ApiError from what this returns.
 */

export const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';
/** What the route rate limit answers with. Never shown to anyone. */
export const THROTTLER_TEXT = 'ThrottlerException: Too Many Requests';

const text = value => String(value ?? '').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Seconds from a Retry-After header (a number of seconds or an HTTP date), or null. */
export function parseRetryAfter(value, now = Date.now()) {
  const raw = text(Array.isArray(value) ? value[0] : value);
  if (!raw) return null;
  if (/^\d+$/.test(raw)) { const seconds = Number(raw); return seconds > 0 ? seconds : null; }
  const at = Date.parse(raw);
  if (!Number.isFinite(at)) return null;
  const seconds = Math.ceil((at - now) / 1000);
  return seconds > 0 ? seconds : null;
}

/** The line for a route-throttle 429: how long to wait when Keystone said, a few minutes otherwise. */
export function tooManyMessage(retryAfterSeconds) {
  const seconds = Number(retryAfterSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return TOO_MANY;
  if (seconds < 60) return `Too many attempts. Try again in ${plural(Math.ceil(seconds), 'second')}.`;
  return `Too many attempts. Try again in ${plural(Math.ceil(seconds / 60), 'minute')}.`;
}

/** True for the route rate limit's own 429 (its raw text, or no text at all), not a 429 a handler wrote words for. */
export const isRouteThrottle = (status, message) => status === 429 && (!text(message) || /ThrottlerException/i.test(text(message)));

/**
 * The fields of an ApiError for one failed answer. `retryAfter` is the raw Retry-After header; `fallback` is the message when the body has none.
 * The route throttle's raw text is replaced by plain words; every other message is kept as Keystone wrote it.
 */
export function apiErrorFields(status, payload, retryAfter, fallback = '') {
  const body = payload && typeof payload === 'object' ? payload : {};
  const message = Array.isArray(body.message) ? body.message.filter(part => typeof part === 'string').join('\n') : typeof body.message === 'string' ? body.message : '';
  const retryAfterSeconds = status === 429 ? parseRetryAfter(retryAfter) ?? undefined : undefined;
  const context = body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? body.context : undefined;
  return {
    message: isRouteThrottle(status, message) ? tooManyMessage(retryAfterSeconds) : message || fallback,
    code: typeof body.code === 'string' && body.code ? body.code : undefined,
    reason: typeof body.reason === 'string' && body.reason ? body.reason : undefined,
    context,
    requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
    details: Array.isArray(body.details) ? body.details : undefined,
    retryAfterSeconds,
  };
}
