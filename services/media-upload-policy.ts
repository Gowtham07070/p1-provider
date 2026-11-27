import { api } from './api';

export type MediaUploadPolicy = { version: number; purposes: Record<string, Record<string, { maxBytes: number }>> };
export type PickedMediaFile = { size?: number | null; mimeType?: string | null };
export type MediaFileValidation = { ok: true; maxBytes: number } | { ok: false; code: 'FILE_TYPE_NOT_SUPPORTED' | 'FILE_SIZE_UNKNOWN' | 'FILE_TOO_LARGE'; message: string };

export async function getMediaUploadPolicy() { return (await api.get<MediaUploadPolicy>('/media/upload-policy')).data; }

export function validatePickedMediaFile(policy: MediaUploadPolicy, purpose: string, file: PickedMediaFile): MediaFileValidation {
  const rule = file.mimeType ? policy.purposes[purpose]?.[file.mimeType.toLowerCase()] : undefined;
  if (!rule) return { ok: false, code: 'FILE_TYPE_NOT_SUPPORTED', message: 'This file type is not supported. Videos are not available yet.' };
  if (!Number.isSafeInteger(file.size) || (file.size ?? 0) < 0) return { ok: false, code: 'FILE_SIZE_UNKNOWN', message: 'The file size could not be checked. Choose a different file.' };
  if (file.size! > rule.maxBytes) return { ok: false, code: 'FILE_TOO_LARGE', message: `This file is too large. The maximum size is ${Math.floor(rule.maxBytes / (1024 * 1024))} MiB.` };
  return { ok: true, maxBytes: rule.maxBytes };
}
