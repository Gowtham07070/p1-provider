import { router } from 'expo-router';
import { leads } from './client';
import { leadForRequest, routeForTarget, type NotificationTarget } from './notification-view.mjs';
import { notifications } from './notifications';
import { unreadNotifications } from './notification-live';
import { dismissPushFor } from './push';

/**
 * Where a notification opens. A new enquiry (INQUIRY {requestId}) opens the partner's lead invitation for that request, where they answer
 * it (Interested, Decline, Ask a question); without one (or when the invitations cannot be read) it opens the enquiry. Every other target
 * maps directly (services/notification-view.mjs). Null: the partner app has no screen for it.
 */
export async function hrefForTarget(target: NotificationTarget): Promise<string | null> {
  if (target?.screen === 'INQUIRY' && typeof target.params?.requestId === 'string') {
    const invitationId = await leads.list().then(list => leadForRequest(list, target.params?.requestId)).catch(() => null);
    if (invitationId) return `/leads/${encodeURIComponent(invitationId)}`;
  }
  return routeForTarget(target);
}

/**
 * Opens what a notification is about (from the list or a tapped push) and marks it read, unless the caller already did. With nothing to
 * open, `fallback` runs (the list for a push; nothing for a row in the list).
 */
// One open at a time: a new-enquiry notification looks the invitation up first, and a second tap meanwhile would open it twice.
let opening = false;

/**
 * `fromPush`: tapped in the notification shade, where it is not known whether it was read already, so the count is read back from
 * Keystone after marking it read instead of being lowered here (a list row knows, and lowers it at once).
 */
export async function openNotification(input: { id: string | null; target: NotificationTarget; alreadyRead?: boolean; fromPush?: boolean; fallback?: () => void; onReadFailed?: () => void }) {
  if (opening) return;
  opening = true;
  try {
    if (input.id) void dismissPushFor(input.id);
    if (input.id && input.fromPush) {
      void notifications.markRead(input.id).catch(() => undefined).finally(() => { void unreadNotifications.refresh(); });
    } else if (input.id && !input.alreadyRead) {
      unreadNotifications.readOne();
      // Not kept by Keystone (offline, a failed request): the row shows unread again and the count is read back, so nothing is silently lost.
      void notifications.markRead(input.id).catch(() => { input.onReadFailed?.(); void unreadNotifications.refresh(); });
    }
    const href = await hrefForTarget(input.target);
    if (href) router.push(href as never);
    else input.fallback?.();
  } finally { opening = false; }
}
