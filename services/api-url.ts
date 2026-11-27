const PREFIX = '/api/v1';

export function resolveApiBaseUrl(value: string | undefined): string {
  const raw = value?.trim();
  if (!raw) throw new Error('API address is not configured. Set EXPO_PUBLIC_API_BASE_URL.');
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error('EXPO_PUBLIC_API_BASE_URL must be an absolute HTTP(S) URL.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('API URL must use HTTP or HTTPS.');
  if (url.username || url.password || url.search || url.hash) throw new Error('API URL cannot contain credentials, queries or fragments.');
  const path = url.pathname.replace(/\/+$/, '');
  if (path && path !== PREFIX) throw new Error('API URL must have no path, or end in /api/v1.');
  url.pathname = PREFIX;
  return url.toString().replace(/\/$/, '');
}
