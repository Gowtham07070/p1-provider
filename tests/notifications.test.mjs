import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const view = await import('../services/notification-view.mjs');
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const id = '9f1c2d3e-4b5a-4c6d-8e7f-001122334455';

test('a notification opens the partner screen it is about, and nothing when the app has none', () => {
  assert.equal(view.routeForTarget({ screen: 'INQUIRY', params: { requestId: id } }), `/enquiries/${id}`);
  assert.equal(view.routeForTarget({ screen: 'QUOTATION', params: { quotationId: id } }), `/quotations/${id}`);
  for (const screen of ['BOOKING', 'PAYMENT_AGREEMENT', 'COMPLETION']) assert.equal(view.routeForTarget({ screen, params: { bookingId: id } }), `/bookings/${id}`);
  assert.equal(view.routeForTarget({ screen: 'EVENT', params: { eventId: id } }), `/events/${id}`);
  assert.equal(view.routeForTarget({ screen: 'CONVERSATION', params: { conversationId: id } }), `/conversations/${id}`);
  assert.equal(view.routeForTarget({ screen: 'PROVIDER_VERIFICATION', params: { verificationId: id } }), '/(onboarding)/verification');
  for (const screen of ['RESCUE_INVITATION', 'SETTLEMENT', 'REVIEW', 'ADMIN_RESCUE']) assert.equal(view.routeForTarget({ screen, params: { x: id } }), null);
  assert.equal(view.routeForTarget(null), null);
});

test('a new-enquiry notification opens the partner’s lead invitation for that request (newest wave), or the enquiry without one', () => {
  const invites = [
    { id: 'inv-old', requestId: id, wave: 1, createdAt: '2026-12-01T10:00:00Z' },
    { id: 'inv-new', requestId: id, wave: 2, createdAt: '2026-12-02T10:00:00Z' },
    { id: 'inv-other', requestId: 'another-request', wave: 3 },
  ];
  assert.equal(view.leadForRequest(invites, id), 'inv-new');
  assert.equal(view.leadForRequest(invites, 'missing'), null);
  assert.equal(view.leadForRequest([{ id: '../admin', requestId: id }], id), null);
  assert.equal(view.leadForRequest(null, id), null);
  assert.equal(view.leadForRequest(invites, ''), null);
});

test('ids that are missing or could change the path are refused', () => {
  assert.equal(view.routeForTarget({ screen: 'BOOKING', params: {} }), null);
  assert.equal(view.routeForTarget({ screen: 'BOOKING', params: { bookingId: '../admin' } }), null);
  assert.equal(view.routeForTarget({ screen: 'BOOKING', params: { bookingId: 'a/b?c=1' } }), null);
});

test('badge, icons, tones and times', () => {
  assert.equal(view.badgeText(0), ''); assert.equal(view.badgeText(7), '7'); assert.equal(view.badgeText(140), '99+');
  assert.equal(view.iconFor('QUOTATION'), 'receipt'); assert.equal(view.iconFor('SOMETHING_NEW'), 'bell');
  assert.equal(view.toneFor('URGENT'), 'bad'); assert.equal(view.toneFor('HIGH'), 'warn'); assert.equal(view.toneFor('NORMAL'), 'brand');
  const now = new Date('2026-12-16T12:00:00Z');
  assert.equal(view.timeAgo('2026-12-16T11:59:40Z', now), 'Just now');
  assert.equal(view.timeAgo('2026-12-16T11:55:00Z', now), '5 min ago');
  assert.equal(view.timeAgo('2026-12-16T09:00:00Z', now), '3 h ago');
  assert.equal(view.timeAgo('2026-12-15T09:00:00Z', now), 'Yesterday');
  assert.equal(view.timeAgo('not a date', now), '');
});

test('the Today header has the bell and opens the profile, and the notifications screen is a signed-in route', async () => {
  const [dashboard, layout, screen, bell, api] = await Promise.all([
    read('app/(tabs)/dashboard.tsx'), read('app/_layout.tsx'), read('app/notifications.tsx'), read('components/NotificationBell.tsx'), read('services/notifications.ts'),
  ]);
  assert.match(dashboard, /right: <NotificationBell \/>/);
  assert.match(dashboard, /onPress: \(\) => router\.push\('\/\(tabs\)\/profile'\)/);
  assert.match(layout, /const PRIVATE_ROUTES=\[.*'notifications'\];/);
  // A row opens through the shared opener (a new enquiry opens its invitation) and turns unread again if Keystone does not keep the read.
  assert.match(screen, /void openNotification\(\{ id: item\.id, target: item\.target, alreadyRead: item\.read, onReadFailed: \(\) => markRow\(item\.id, false\) \}\);/);
  // The count is Keystone's, shared and live, not the rows loaded so far; older pages survive a return to the list.
  assert.match(screen, /useEffect\(\(\) => unreadNotifications\.subscribe\(setUnread\), \[\]\);/);
  assert.doesNotMatch(screen, /const unread = items\?\.filter/);
  assert.match(screen, /const joins = !!page\.nextCursor && older\.length > 0 && older\.length < current\.length;/);
  assert.match(screen, /setItems\(joins \? \[\.\.\.page\.items, \.\.\.older\] : page\.items\);/);
  assert.match(screen, /backLabel: 'Back', title: 'Notifications'/);
  assert.match(bell, /useEffect\(\(\) => unreadNotifications\.subscribe\(setUnread\), \[\]\);/);
  assert.match(api, /'\/notifications\/unread-count'/);
  assert.match(api, /`\/notifications\/\$\{encodeURIComponent\(id\)\}\/read`/);
});
