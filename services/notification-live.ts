import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { api, accessToken, API_BASE_URL } from './api';
import { notifications, type PartnerNotification } from './notifications';

/**
 * The signed-in partner's unread notification count, shared by every bell, and kept current live over Keystone's `/notifications` socket
 * (notification:new / notification:read / notification:archived each carry the new count). A REST read backs it up when the socket
 * (re)connects, when the app returns to the foreground and when a push arrives, so the count is right even if an event was missed.
 */

type CountListener = (count: number) => void;
type NewListener = (notification: PartnerNotification) => void;

let count = 0;
let owner: string | null = null;
let socket: Socket | null = null;
let foreground: { remove: () => void } | null = null;
const countListeners = new Set<CountListener>();
const newListeners = new Set<NewListener>();

const setCount = (value: unknown) => {
  const next = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : count;
  if (next === count) return;
  count = next;
  countListeners.forEach(listener => listener(count));
};

export const unreadNotifications = {
  get: () => count,
  /** Calls `listener` with every new count; returns the unsubscribe. */
  subscribe: (listener: CountListener) => { countListeners.add(listener); return () => { countListeners.delete(listener); }; },
  /** Reads the count from Keystone (the socket keeps it current in between). */
  refresh: async () => {
    const asked = owner;
    if (!asked) return count;
    const value = await notifications.unreadCount().catch(() => null);
    if (owner === asked && value !== null) setCount(value);
    return count;
  },
  /** A notification was read on this phone (opened from the list or a push): the count drops at once, Keystone confirms it live. */
  readOne: () => setCount(Math.max(0, count - 1)),
  allRead: () => setCount(0),
};

/** Calls `listener` with each notification as it arrives live (the open list adds it at the top). */
export const onNewNotification = (listener: NewListener) => { newListeners.add(listener); return () => { newListeners.delete(listener); }; };

/** Connects for the signed-in partner (again for a new account). Safe to call more than once. */
export function connectNotificationLive(userId: string) {
  if (owner === userId && socket) return;
  disconnectNotificationLive();
  owner = userId;
  const origin = new URL(API_BASE_URL).origin;
  const live = io(`${origin}/notifications`, {
    // A fresh token on every (re)connect: the socket is closed by Keystone when the token it was opened with expires.
    auth: callback => { void accessToken().then(token => callback({ token: token ?? '' })); },
    transports: ['websocket', 'polling'],
    reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 15_000,
    // Its own connection: Keystone closing this socket (an expired token) must not take the chat and event sockets down with it, nor the
    // other way round (socket.io-client otherwise shares one connection per server).
    forceNew: true,
  });
  socket = live;
  live.on('notification:ready', () => { void unreadNotifications.refresh(); });
  live.on('notification:new', (event: { notification?: PartnerNotification; unreadCount?: number }) => {
    setCount(event?.unreadCount);
    if (event?.notification?.id) newListeners.forEach(listener => listener(event.notification as PartnerNotification));
  });
  live.on('notification:read', (event: { unreadCount?: number }) => setCount(event?.unreadCount));
  live.on('notification:archived', (event: { unreadCount?: number }) => setCount(event?.unreadCount));
  // The access token ran out (Keystone says so, or just closes the socket): renew it through the API (its interceptor refreshes it), then
  // reconnect with the new one. Socket.IO does not reconnect by itself after the server closed it; a short gap stops a tight loop.
  let renewing = false;
  let lastRenew = 0;
  const renew = () => {
    if (socket !== live || renewing || live.connected) return;
    renewing = true;
    const wait = Math.max(0, lastRenew + 5_000 - Date.now());
    setTimeout(() => {
      lastRenew = Date.now();
      void api.get('/auth/me').catch(() => undefined).then(() => { renewing = false; if (socket === live && !live.connected) live.connect(); });
    }, wait);
  };
  live.on('notification:error', (event: { code?: string }) => { if (event?.code === 'UNAUTHORIZED') renew(); });
  live.on('disconnect', (reason: string) => { if (reason === 'io server disconnect') renew(); });
  foreground = AppState.addEventListener('change', state => {
    if (state !== 'active' || socket !== live) return;
    if (!live.connected) live.connect();
    void unreadNotifications.refresh();
  });
  void unreadNotifications.refresh();
}

/** Signing out (or a different account): the socket closes and the count starts again from 0. */
export function disconnectNotificationLive() {
  foreground?.remove(); foreground = null;
  const old = socket;
  socket = null; owner = null;
  old?.removeAllListeners(); old?.disconnect();
  setCount(0);
}
