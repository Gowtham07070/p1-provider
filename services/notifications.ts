import { api } from './api';
import type { NotificationTarget } from './notification-view.mjs';

export type PartnerNotification = {
  id: string; type: string; category: string; priority: string; title: string; message: string;
  read: boolean; readAt: string | null; createdAt: string; target: NotificationTarget;
};
export type NotificationPage = { items: PartnerNotification[]; nextCursor: string | null; unreadCount: number };

/** The signed-in partner's own notifications (Keystone only returns the caller's). */
export const notifications = {
  unreadCount: async (signal?: AbortSignal) => {
    const { data } = await api.get<{ unread: number }>('/notifications/unread-count', { signal });
    return Number.isFinite(data?.unread) ? data.unread : 0;
  },
  list: async (cursor?: string | null, signal?: AbortSignal): Promise<NotificationPage> => {
    const { data } = await api.get<NotificationPage>('/notifications', { params: { limit: 30, ...(cursor ? { cursor } : {}) }, signal });
    if (!Array.isArray(data?.items)) throw new Error('Keystone returned an invalid notification list.');
    return { items: data.items, nextCursor: typeof data.nextCursor === 'string' ? data.nextCursor : null, unreadCount: data.unreadCount ?? 0 };
  },
  markRead: (id: string) => api.post(`/notifications/${encodeURIComponent(id)}/read`),
  markAllRead: () => api.post('/notifications/read-all', {}),
};
