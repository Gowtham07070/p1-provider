import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { resolveApiBaseUrl } from './api-url';
import { apiErrorFields } from './api-error.mjs';
import { OFFLINE_CODE, OFFLINE_MESSAGE, reportOnline } from './network';

// Plain http is accepted only in development builds (a backend on this computer); release builds must use https.
// Automated UI tests (scripts/e2e-android.sh) point a development build at their own throwaway backend with EXPO_PUBLIC_E2E_API_BASE_URL.
// It is a separate name because in a development build the project's .env files override EXPO_PUBLIC_API_BASE_URL; release builds never set it.
const E2E_API_BASE_URL = typeof __DEV__ !== 'undefined' && __DEV__ ? process.env.EXPO_PUBLIC_E2E_API_BASE_URL : undefined;
export const API_BASE_URL = resolveApiBaseUrl(E2E_API_BASE_URL || process.env.EXPO_PUBLIC_API_BASE_URL, { allowHttp: typeof __DEV__ !== 'undefined' && __DEV__ });
const baseURL = API_BASE_URL;
export const api = axios.create({ baseURL, timeout: 15_000, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } });
const tokenKeys = { access: 'keystone.access', refresh: 'keystone.refresh' };
let refreshTask: Promise<string | null> | null = null;
/**
 * Bumped whenever the stored session is cleared (sign-out, expiry, or a new sign-in, which clears first). A token refresh that started
 * under an older session is discarded instead of writing that session's tokens over the new one.
 */
let sessionGeneration = 0;
/**
 * Requests that must not trigger a token refresh: they either create a session or do not need one. Everything else, including
 * /auth/me and /auth/logout, refreshes an expired access token and retries, so signing out still revokes the session on the server.
 */
const NO_REFRESH = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/forgot-password', '/auth/reset-password', '/auth/email-otp'];
export const skipsRefresh = (url: string | undefined) => !url || NO_REFRESH.some(path => url.includes(path));
let sessionExpiredHandler: (() => void) | null = null;
export function onSessionExpired(handler: (() => void) | null) { sessionExpiredHandler = handler; }

export class ApiError extends Error {
  /**
   * `reason`: the machine-readable reason some handlers send beside the message, for example EMAIL_NOT_VERIFIED or BUSINESS_NAME_LOCKED.
   * `context`: facts that come with the reason (for EMAIL_NOT_VERIFIED: the e-mail, whether a code was sent, and the sign-up ticket).
   * `retryAfterSeconds`: from a 429's Retry-After header, when Keystone sent one.
   */
  constructor(message: string, public status = 0, public code = 'REQUEST_FAILED', public requestId?: string, public details?: unknown[], public reason?: string,
    public context?: Record<string, unknown>, public retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function saveTokens(accessToken: string, refreshToken: string) {
  await SecureStore.setItemAsync(tokenKeys.access, accessToken);
  await SecureStore.setItemAsync(tokenKeys.refresh, refreshToken);
}
export async function clearTokens() {
  sessionGeneration += 1;
  await Promise.all([SecureStore.deleteItemAsync(tokenKeys.access), SecureStore.deleteItemAsync(tokenKeys.refresh)]);
}
export async function accessToken() { return SecureStore.getItemAsync(tokenKeys.access); }

api.interceptors.request.use(async (config) => {
  const token = await accessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

async function refresh(): Promise<string | null> {
  if (refreshTask) return refreshTask;
  refreshTask = (async () => {
    const generation = sessionGeneration;
    const refreshToken = await SecureStore.getItemAsync(tokenKeys.refresh);
    if (!refreshToken) return null;
    try {
      const { data } = await axios.post(`${baseURL}/auth/refresh`, { refreshToken }, { timeout: 15_000, headers: { Accept: 'application/json' } });
      // Signed out, or another account signed in, while this was in flight: its tokens belong to a session that no longer exists.
      if (generation !== sessionGeneration) return null;
      if (typeof data?.accessToken !== 'string' || typeof data?.refreshToken !== 'string') {
        await clearTokens();
        sessionExpiredHandler?.();
        throw new ApiError('The server returned an invalid refreshed session.', 502, 'INVALID_RESPONSE');
      }
      await saveTokens(data.accessToken, data.refreshToken);
      return data.accessToken as string;
    } catch (error) {
      if (generation === sessionGeneration && axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) await clearTokens();
      if (error instanceof ApiError) throw error;
      throw error;
    }
  })().finally(() => { refreshTask = null; });
  return refreshTask;
}

api.interceptors.response.use((response) => { reportOnline(true); return response; }, async (error: AxiosError) => {
  // Any answer from the server means the connection works; no answer at all means the partner is offline.
  reportOnline(!!error.response);
  const request = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
  if (error.response?.status === 401 && request && !request._retried && !skipsRefresh(request.url)) {
    request._retried = true;
    let token: string | null;
    try { token = await refresh(); }
    catch (refreshError) {
      if (axios.isAxiosError(refreshError) && [401, 403].includes(refreshError.response?.status ?? 0)) sessionExpiredHandler?.();
      return Promise.reject(normalizeApiError(refreshError));
    }
    if (token) {
      request.headers.Authorization = `Bearer ${token}`;
      return api(request);
    }
    if (!await SecureStore.getItemAsync(tokenKeys.refresh)) {
      await clearTokens();
      sessionExpiredHandler?.();
    }
  } else if (error.response?.status === 401 && request?._retried && !skipsRefresh(request.url)) {
    await clearTokens();
    sessionExpiredHandler?.();
  }
  return Promise.reject(normalizeApiError(error));
});

/**
 * Checks whether Keystone can be reached, using the public liveness probe (no sign-in, no rate limit). Any answer, even an error status,
 * means the connection works. Used while the app is offline to notice the connection coming back.
 */
export async function probeConnection() {
  try {
    await axios.get(`${baseURL}/health/live`, { timeout: 8_000, headers: { Accept: 'application/json' } });
    reportOnline(true);
  } catch (error) {
    reportOnline(axios.isAxiosError(error) && !!error.response);
  }
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const headers = error.response?.headers as (Record<string, unknown> & { get?: (name: string) => unknown }) | undefined;
    const retryAfter = typeof headers?.get === 'function' ? headers.get('retry-after') : headers?.['retry-after'];
    // The route rate limit answers "ThrottlerException: Too Many Requests"; that text is replaced (with Retry-After when sent) and never shown.
    const fields = apiErrorFields(status, error.response?.data, retryAfter, status === 0 ? OFFLINE_MESSAGE : error.message);
    const code = fields.code || (status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : status === 0 ? OFFLINE_CODE : 'REQUEST_FAILED');
    return new ApiError(fields.message, status, code, fields.requestId, fields.details, fields.reason, fields.context, fields.retryAfterSeconds);
  }
  return new ApiError(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
}

export function friendlyError(error: unknown) {
  const normalized = normalizeApiError(error);
  if (normalized.status === 403) return 'You do not have access to this action.';
  if (normalized.status === 404) return 'This item is no longer available.';
  if (normalized.status === 409) return 'This item changed. Refresh and try again.';
  return normalized.message;
}
