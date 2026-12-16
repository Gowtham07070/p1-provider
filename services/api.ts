import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { resolveApiBaseUrl } from './api-url';

// Plain http is accepted only in development builds (a backend on this computer); release builds must use https.
export const API_BASE_URL = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL, { allowHttp: typeof __DEV__ !== 'undefined' && __DEV__ });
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
  constructor(message: string, public status = 0, public code = 'REQUEST_FAILED', public requestId?: string, public details?: unknown[]) {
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

api.interceptors.response.use((response) => response, async (error: AxiosError) => {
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

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const payload = error.response?.data as { message?: string | string[]; code?: string; requestId?: string; details?: unknown[] } | undefined;
    const message = Array.isArray(payload?.message) ? payload.message.join('\n') : payload?.message;
    const code = payload?.code || (status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : status === 0 ? 'NETWORK_ERROR' : 'REQUEST_FAILED');
    return new ApiError(message || (status === 0 ? 'Unable to reach Keystone. Check your internet connection and try again.' : error.message), status, code, payload?.requestId, payload?.details);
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
