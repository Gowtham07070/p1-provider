import { Linking } from 'react-native';
import { api } from './api';
import { uploadProviderMedia, waitUntilAvailable, type PickedProviderFile } from './provider-media';

/** A PDF attached to a quote, as Keystone lists it. */
export type QuoteDocument = { id: string; displayName?: string; sizeBytes?: number | null; createdAt?: string; pages?: number };

/** Where an upload is, for the screen to say so. */
export type QuoteUploadStep = 'uploading' | 'checking' | 'attaching';

const path = (id: string) => `/media/${encodeURIComponent(id)}`;

/**
 * A quote's PDF documents (one quote can hold up to ten). Keystone keeps them private: the partner who uploaded them and the
 * customer, once the quote is sent, can open them; nobody else.
 */
export const quoteDocuments = {
  list: async (quotationId: string, signal?: AbortSignal): Promise<QuoteDocument[]> => {
    const { data } = await api.get<{ items?: QuoteDocument[] }>('/media/attached', { params: { context: 'QUOTATION_DOCUMENT', contextId: quotationId }, signal });
    return Array.isArray(data?.items) ? data.items : [];
  },

  /**
   * Sends the PDF, waits for Keystone's security check and attaches it to the quote. If the check is still running when the wait
   * ends, the error says so and the file is kept: trying again resumes without sending it again.
   */
  upload: async (quotationId: string, file: PickedProviderFile, onStep?: (step: QuoteUploadStep) => void, signal?: AbortSignal) => {
    onStep?.('uploading');
    const stored = await uploadProviderMedia(quotationId, 'QUOTATION_DOCUMENT', { ...file, mimeType: file.mimeType || 'application/pdf' }, signal);
    onStep?.('checking');
    await waitUntilAvailable(stored.id, { signal });
    onStep?.('attaching');
    const { data } = await api.post<QuoteDocument>(`${path(stored.id)}/attach`, {}, { signal });
    return data;
  },

  /** Takes a PDF off the quote (only while the partner can still change the quote). */
  remove: async (id: string) => { await api.delete(path(id)); },

  /** Opens the PDF in the phone's viewer through a short-lived link. Returns false when no link could be made. */
  open: async (id: string): Promise<boolean> => {
    const { data } = await api.post<{ url?: string }>(`${path(id)}/download-url`, {});
    const url = typeof data?.url === 'string' && /^https?:\/\//.test(data.url) ? data.url : null;
    if (!url) return false;
    await Linking.openURL(url);
    return true;
  },
};
