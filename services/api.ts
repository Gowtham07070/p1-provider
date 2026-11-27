import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import { resolveApiBaseUrl } from './api-url';

export const API_BASE_URL = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_BASE_URL);
const baseURL = API_BASE_URL;
export const api = axios.create({ baseURL, timeout: 15_000, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } });
const tokenKeys = { access: 'keystone.access', refresh: 'keystone.refresh' };
let refreshTask: Promise<string | null> | null = null;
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
    const refreshToken = await SecureStore.getItemAsync(tokenKeys.refresh);
    if (!refreshToken) return null;
    try {
      const { data } = await axios.post(`${baseURL}/auth/refresh`, { refreshToken }, { timeout: 15_000, headers: { Accept: 'application/json' } });
      if (typeof data?.accessToken !== 'string' || typeof data?.refreshToken !== 'string') {
        await clearTokens();
        sessionExpiredHandler?.();
        throw new ApiError('The server returned an invalid refreshed session.', 502, 'INVALID_RESPONSE');
      }
      await saveTokens(data.accessToken, data.refreshToken);
      return data.accessToken as string;
    } catch (error) {
      if (axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) await clearTokens();
      if (error instanceof ApiError) throw error;
      throw error;
    }
  })().finally(() => { refreshTask = null; });
  return refreshTask;
}

api.interceptors.response.use((response) => response, async (error: AxiosError) => {
  const request = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
  if (error.response?.status === 401 && request && !request._retried && !request.url?.includes('/auth/')) {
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
  } else if (error.response?.status === 401 && request?._retried && !request.url?.includes('/auth/')) {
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
