import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { accessToken } from '@/services/api';
import { setEventRealtimeSession, subscribeToEvent } from './events';
import type { EventUpdateMessage } from './event-socket-manager';

/** How long to gather live changes before reloading once, so a burst of updates (or several events at once) is one reload. */
const REFRESH_DELAY_MS = 400;

/**
 * Keeps a screen live for the events it shows: a change to any of them reloads the screen once.
 *
 * - The server confirms each subscription with a "reconcile". The first one per event is skipped: the screen has just loaded its
 *   data itself, so reloading again would only repeat it (once per event). Later reconciles (after a reconnect) do reload.
 * - Every reload request is gathered into one, however many events change.
 * - With no events to watch it does nothing. It never closes the shared connection itself: other open screens may be using it,
 *   and it closes on its own once the last subscription is gone.
 */
export function useEventRealtime(userId: string | null | undefined, eventIds: string[], onRefresh: () => void, onAccessRevoked?: (eventId: string) => void) {
  const callbacks = useRef({ onRefresh, onAccessRevoked }); callbacks.current = { onRefresh, onAccessRevoked };
  const key = [...new Set(eventIds.filter(Boolean))].sort().join('|');
  useFocusEffect(useCallback(() => {
    if (!userId || !key) return;
    let active = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const confirmed = new Set<string>();
    const refresh = () => {
      if (!active || timers.size) return;
      const timer = setTimeout(() => { timers.delete(timer); if (active) callbacks.current.onRefresh(); }, REFRESH_DELAY_MS);
      timers.add(timer);
    };
    const unsubscribers = key.split('|').map((eventId) => subscribeToEvent(eventId, {
      onUpdate: (_message: EventUpdateMessage) => refresh(),
      onReconcile: () => { if (confirmed.has(eventId)) refresh(); else confirmed.add(eventId); },
      onAccessRevoked: () => callbacks.current.onAccessRevoked?.(eventId),
    }));
    void accessToken().then((token) => { if (active) setEventRealtimeSession(userId, token); }).catch((error: unknown) => {
      if (active) console.warn('Event realtime could not read the secure session; REST remains available.', error instanceof Error ? error.message : 'Session unavailable');
    });
    return () => { active = false; timers.forEach(clearTimeout); unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [userId, key]));
}
