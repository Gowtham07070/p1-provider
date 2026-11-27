import type { Socket } from 'socket.io-client';

export type EventUpdateMessage = { id: string; eventId: string; type: string; occurredAt: string; data: Record<string, unknown> };
export type EventSocketHandlers = { onUpdate?: (message: EventUpdateMessage) => void; onReconcile?: () => void; onAccessRevoked?: () => void };
type Ack = { ok: boolean; error?: { code: string } };
type SocketLike = Pick<Socket, 'on' | 'off' | 'emit' | 'connect' | 'disconnect' | 'connected' | 'auth'>;

export class EventSocketManager {
  private socket: SocketLike | null = null;
  private userId: string | null = null;
  private token: string | null = null;
  private readonly subscriptions = new Map<string, Set<EventSocketHandlers>>();
  private readonly subscribed = new Set<string>();
  private readonly seen = new Set<string>();
  private refreshing = false;

  constructor(private readonly createSocket: (token: string) => SocketLike, private readonly getToken: () => Promise<string | null>, private readonly refreshSession: () => Promise<void>) {}

  async setSession(userId: string | null, token: string | null) {
    if (!userId || !token) { this.disconnect(); return; }
    if (this.userId && this.userId !== userId) this.disconnect();
    this.userId = userId;
    if (this.socket && this.token !== token) { this.token = token; this.socket.auth = { token }; this.socket.disconnect(); this.socket.connect(); return; }
    this.token = token;
    if (this.socket) return;
    const socket = this.createSocket(token); this.socket = socket;
    socket.on('connect', this.onConnect); socket.on('event:update', this.onUpdate); socket.on('event:access-revoked', this.onRevoked); socket.on('connect_error', this.onConnectError); socket.connect();
  }

  subscribe(eventId: string, handlers: EventSocketHandlers) {
    let handlersForEvent = this.subscriptions.get(eventId);
    if (!handlersForEvent) { handlersForEvent = new Set(); this.subscriptions.set(eventId, handlersForEvent); }
    handlersForEvent.add(handlers);
    if (this.socket?.connected) {
      if (this.subscribed.has(eventId)) handlers.onReconcile?.();
      else this.emitSubscribe(eventId);
    }
    return () => {
      const current = this.subscriptions.get(eventId); if (!current) return;
      current.delete(handlers);
      if (!current.size) { this.subscriptions.delete(eventId); this.subscribed.delete(eventId); if (this.socket?.connected) this.socket.emit('event:unsubscribe', { eventId }); if (!this.subscriptions.size) this.disconnect(); }
    };
  }

  disconnect() {
    const socket = this.socket;
    if (socket) { socket.off('connect', this.onConnect); socket.off('event:update', this.onUpdate); socket.off('event:access-revoked', this.onRevoked); socket.off('connect_error', this.onConnectError); socket.disconnect(); }
    this.socket = null; this.userId = null; this.token = null; this.subscriptions.clear(); this.subscribed.clear(); this.seen.clear();
  }

  private onConnect = () => { this.subscribed.clear(); for (const eventId of this.subscriptions.keys()) this.emitSubscribe(eventId); };
  private emitSubscribe(eventId: string) {
    if (this.subscribed.has(eventId)) return;
    this.subscribed.add(eventId);
    this.socket?.emit('event:subscribe', { eventId }, (ack: Ack) => {
      if (ack?.ok) this.subscriptions.get(eventId)?.forEach((handler) => handler.onReconcile?.());
      else { this.subscribed.delete(eventId); if (['FORBIDDEN', 'UNAUTHORIZED'].includes(ack?.error?.code || '')) this.revoke(eventId); }
    });
  }
  private onUpdate = (message: EventUpdateMessage) => {
    if (!message?.id || !message.eventId || this.seen.has(message.id)) return;
    this.seen.add(message.id); if (this.seen.size > 200) this.seen.delete(this.seen.values().next().value as string);
    this.subscriptions.get(message.eventId)?.forEach((handler) => handler.onUpdate?.(message));
  };
  private onRevoked = (message: { eventId?: string }) => { if (message?.eventId) this.revoke(message.eventId); };
  private revoke(eventId: string) {
    const handlers = this.subscriptions.get(eventId); this.subscriptions.delete(eventId); this.subscribed.delete(eventId);
    if (this.socket?.connected) this.socket.emit('event:unsubscribe', { eventId });
    handlers?.forEach((handler) => handler.onAccessRevoked?.()); if (!this.subscriptions.size) this.disconnect();
  }
  private onConnectError = async (error: Error) => {
    if (this.refreshing || !/unauthorized/i.test(error.message) || !this.userId) return;
    this.refreshing = true; const owner = this.userId;
    try { await this.refreshSession(); if (this.userId !== owner) return; const token = await this.getToken(); if (token && token !== this.token) await this.setSession(owner, token); }
    catch { /* Keep the socket disconnected; REST surfaces authentication errors to the screen. */ }
    finally { this.refreshing = false; }
  };
}
