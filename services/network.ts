/**
 * Whether the app can reach Keystone right now, learned from real requests (no native network package needed).
 *
 * Every API response marks the app online; a request that gets no answer at all (no internet, server unreachable, timeout) marks it
 * offline. While offline, a light probe checks every few seconds and when the app comes back to the foreground, so the app notices the
 * connection coming back even if the partner does nothing. Screens read this through `useOnline()` in ui/Feedback.
 */

/** The message every "could not reach Keystone" error carries (see normalizeApiError). */
export const OFFLINE_MESSAGE = 'Unable to reach Keystone. Check your internet connection and try again.';
export const OFFLINE_CODE = 'NETWORK_ERROR';

type Listener = (online: boolean) => void;
let online = true;
const listeners = new Set<Listener>();

export function isOnline() { return online; }

export function reportOnline(next: boolean) {
  if (next === online) return;
  online = next;
  listeners.forEach(listener => listener(next));
}

export function subscribeOnline(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * True for an error that means "no connection", whether it is the error object or the text a screen kept from friendlyError().
 * Errors with an answer from the server (403, 404, 500 …) are not offline errors.
 */
export function isOfflineError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'string') return error === OFFLINE_MESSAGE;
  if (typeof error === 'object' && 'code' in error) return (error as { code?: unknown }).code === OFFLINE_CODE;
  return false;
}
