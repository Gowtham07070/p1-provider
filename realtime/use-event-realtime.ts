import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { accessToken } from '@/services/api';
import { disconnectEventRealtime, setEventRealtimeSession, subscribeToEvent } from './events';
import type { EventUpdateMessage } from './event-socket-manager';

export function useEventRealtime(userId: string | null | undefined, eventIds: string[], onRefresh: () => void, onAccessRevoked?: (eventId: string) => void) {
  const callbacks = useRef({ onRefresh, onAccessRevoked }); callbacks.current = { onRefresh, onAccessRevoked };
  const key = [...new Set(eventIds.filter(Boolean))].sort().join('|');
  useFocusEffect(useCallback(() => {
    if (!userId || !key) { disconnectEventRealtime(); return; }
    let active = true; const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const unsubscribers = key.split('|').map((eventId) => subscribeToEvent(eventId, {
      onUpdate: (_message: EventUpdateMessage) => { const old = timers.get(eventId); if (old) clearTimeout(old); timers.set(eventId, setTimeout(() => { timers.delete(eventId); callbacks.current.onRefresh(); }, 250)); },
      onReconcile: () => callbacks.current.onRefresh(),
      onAccessRevoked: () => callbacks.current.onAccessRevoked?.(eventId),
    }));
    void accessToken().then((token) => { if (active) setEventRealtimeSession(userId, token); }).catch((error: unknown) => {
      if (active) console.warn('Event realtime could not read the secure session; REST remains available.', error instanceof Error ? error.message : 'Session unavailable');
    });
    return () => { active = false; timers.forEach(clearTimeout); unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [userId, key]));
}
