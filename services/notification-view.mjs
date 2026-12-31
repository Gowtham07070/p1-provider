/**
 * How partner notifications are shown and where they open. Kept free of React Native so it can be unit tested.
 * Keystone sends each notification with a target (a screen name and ids). Only targets the partner app has a screen for open
 * anything; the rest are still listed and are marked read when tapped.
 */

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const seg = (value) => (typeof value === 'string' && ID.test(value) ? encodeURIComponent(value) : null);

/** The app route a notification opens, or null when the partner app has no screen for it (or the ids look wrong). */
export function routeForTarget(target) {
  if (!target || typeof target !== 'object' || typeof target.screen !== 'string') return null;
  const p = target.params && typeof target.params === 'object' ? target.params : {};
  const go = (prefix, value) => { const id = seg(value); return id ? `${prefix}/${id}` : null; };
  switch (target.screen) {
    case 'INQUIRY': return go('/enquiries', p.requestId);
    case 'QUOTATION': return go('/quotations', p.quotationId);
    case 'BOOKING': case 'PAYMENT_AGREEMENT': case 'COMPLETION': return go('/bookings', p.bookingId);
    case 'EVENT': return go('/events', p.eventId);
    case 'CONVERSATION': return go('/conversations', p.conversationId);
    case 'PROVIDER_VERIFICATION': return '/(onboarding)/verification';
    default: return null;
  }
}

/**
 * The lead invitation a new-enquiry notification is about. Keystone targets it as INQUIRY {requestId} (the customer's request), but the
 * partner answers on the invitation (Interested, Decline, Ask a question), so the app opens that when it has one for the request: the
 * newest by wave, then by time. Null when this partner has no invitation for it (the enquiry screen opens instead).
 */
export function leadForRequest(invitations, requestId) {
  if (!Array.isArray(invitations) || typeof requestId !== 'string' || !requestId) return null;
  const mine = invitations.filter(inv => inv && inv.requestId === requestId && typeof inv.id === 'string' && ID.test(inv.id));
  if (!mine.length) return null;
  mine.sort((a, b) => (Number(b.wave) || 0) - (Number(a.wave) || 0) || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  return mine[0].id;
}

const ICONS = {
  ENQUIRY: 'sparkle', QUOTATION: 'receipt', BOOKING: 'calendar', PAYMENT: 'rupee', REFUND: 'rupee', EARNINGS: 'wallet', SETTLEMENT: 'wallet',
  EVENT: 'calendar', MESSAGE: 'chat', CHAT: 'chat', RESCUE: 'lifebuoy', REPLACEMENT: 'swap', ACCOUNT: 'shield', REVIEW: 'star',
  REMINDER: 'clock', DISPUTE: 'flag', SYSTEM: 'bell',
};
/** The icon for a notification's category. */
export function iconFor(category) { return ICONS[category] ?? 'bell'; }

/** Urgent and high-priority notices stand out; the rest use the brand colour. */
export function toneFor(priority) { return priority === 'URGENT' ? 'bad' : priority === 'HIGH' ? 'warn' : 'brand'; }

/** "Just now", "5 min ago", "3 h ago", "Yesterday", or a short date. */
export function timeAgo(iso, now = new Date()) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const minutes = Math.floor((now.getTime() - at) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** The badge on the bell: nothing at 0, the number up to 99, then "99+". */
export function badgeText(count) {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}
