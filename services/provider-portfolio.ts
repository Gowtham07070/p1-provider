import { api } from './api';

/** One of the partner's own uploaded files, as Keystone lists it for its owner. */
export type OwnMediaItem = { id: string; context: string; state: string; attached: boolean; moderation?: { status: string } };

export const providerPortfolio = {
  /**
   * The partner's portfolio photos that passed Keystone's checks (newest 100), with each one's approval status. Read from the
   * partner's own files rather than the public portfolio, which shows nothing until the partner is approved and live.
   */
  photos: async (signal?: AbortSignal): Promise<OwnMediaItem[]> => {
    const { data } = await api.get<{ items: OwnMediaItem[] }>('/media?context=VENDOR_PORTFOLIO&state=AVAILABLE&limit=100', { signal });
    if (!Array.isArray(data?.items)) throw new Error('Keystone returned an invalid photo list.');
    return data.items;
  },
  /**
   * A short-lived link to show one of the partner's own photos (Keystone signs it for about a minute; the image loads once). Null when
   * the server cannot give a link (for example direct downloads are off), so the screen shows a plain tile instead.
   */
  photoLink: async (id: string, signal?: AbortSignal): Promise<string | null> => {
    try {
      const { data } = await api.post<{ url?: string }>(`/media/${encodeURIComponent(id)}/download-url`, {}, { signal });
      return typeof data?.url === 'string' && /^https:\/\//.test(data.url) ? data.url : null;
    } catch { return null; }
  },
};

/** A portfolio photo's review status as a partner reads it, with its tag colour. */
export function photoStatus(item: OwnMediaItem): [label: string, tone: 'ok' | 'warn' | 'bad'] {
  const status = item.moderation?.status;
  if (status === 'APPROVED') return ['Approved', 'ok'];
  if (status === 'REJECTED') return ['Not approved', 'bad'];
  return ['In review', 'warn'];
}
