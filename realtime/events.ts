import { io } from 'socket.io-client';
import { accessToken, api, API_BASE_URL } from '@/services/api';
import { EventSocketManager, type EventSocketHandlers } from './event-socket-manager';

let manager: EventSocketManager | null = null;
function getManager() {
  if (manager) return manager;
  try {
    const origin = new URL(API_BASE_URL).origin;
    manager = new EventSocketManager(
      (token) => io(`${origin}/events`, { autoConnect: false, transports: ['websocket', 'polling'], auth: { token }, reconnection: true }),
      accessToken,
      async () => { await api.get('/auth/me'); },
    );
  } catch { return null; }
  return manager;
}
export function setEventRealtimeSession(userId: string | null, token: string | null) { void getManager()?.setSession(userId, token); }
export function subscribeToEvent(eventId: string, handlers: EventSocketHandlers) { return getManager()?.subscribe(eventId, handlers) ?? (() => undefined); }
export function disconnectEventRealtime() { manager?.disconnect(); }
