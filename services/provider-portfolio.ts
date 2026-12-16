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
};
