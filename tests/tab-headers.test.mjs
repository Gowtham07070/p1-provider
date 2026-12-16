import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Today has the brand bar; every other tab uses the one shared large-title header, titled like its tab', async () => {
  const [today, leads, bookings, messages, business] = await Promise.all(['dashboard', 'enquiries', 'bookings', 'messages', 'profile'].map(f => read(`app/(tabs)/${f}.tsx`)));
  assert.match(today, /kind: 'brand', title: 'Keystone Partner'/);
  assert.match(leads, /kind: 'root', title: 'Leads'/);
  assert.match(bookings, /kind: 'root', title: 'Bookings'/);
  assert.match(messages, /kind:'root',title:'Messages'/);
  assert.match(business, /kind: 'root', title: 'Business'/);
  for (const [name, source] of Object.entries({ leads, messages, business })) {
    assert.doesNotMatch(source, /<ScreenHeader/, `${name} still uses the old header`);
    assert.doesNotMatch(source, /<SafeAreaView/, `${name} still draws its own page`);
  }
  const scaffold = await read('ui/Scaffold.tsx');
  // Screen draws the shared RootHeader for every root tab.
  assert.match(scaffold, /header\.kind === 'root' \? \(\n\s*<RootHeader /);
  assert.match(scaffold, /export function RootHeader\(/);
});

test('leads and conversations read the way a partner talks about them', async () => {
  const view = await import('../services/tab-view.mjs');
  assert.deepEqual(view.leadStatus('QUOTATION_PENDING'), ['Quote pending', 'warn']);
  assert.deepEqual(view.leadStatus('CONVERTED'), ['Booked', 'ok']);
  assert.deepEqual(view.leadStatus('SOMETHING_NEW'), ['Something new', 'neutral']);
  assert.equal(view.LEAD_FILTERS[0][0], 'ALL');
  const lead = { category: { name: 'Decor' }, customer: { name: 'Asha' }, city: 'Bengaluru', locality: 'Domlur', requirements: 'Marigold arch' };
  assert.equal(view.leadSummary(lead), 'Asha · Domlur, Bengaluru');
  assert.equal(view.leadMatches(lead, 'marigold'), true);
  assert.equal(view.leadMatches(lead, 'catering'), false);
  assert.equal(view.conversationKind('EVENT_COORDINATION'), 'Event team');
  assert.equal(view.conversationKind('BOOKING_DIRECT'), 'Booking');
  const now = new Date(2026, 11, 16, 15, 0);
  assert.equal(view.conversationTime(new Date(2026, 11, 15, 9, 0).toISOString(), now), 'Yesterday');
  assert.match(view.conversationTime(new Date(2026, 11, 16, 10, 42).toISOString(), now), /10:42/);
  assert.equal(view.conversationTime('nope', now), '');
});

test('every main tab carries the bell and a summary strip under its title', async () => {
  for (const f of ['enquiries', 'bookings', 'messages', 'profile']) {
    const source = await read(`app/(tabs)/${f}.tsx`);
    assert.match(source, /right: ?<NotificationBell( filled)? ?\/>/, `${f} has no bell`);
    assert.match(source, /icon: ?'[a-z]+'/, `${f} has no title icon`);
    assert.doesNotMatch(source, /art: ?\{/, `${f} still has header art`);
    assert.match(source, /summary: ?/, `${f} has no summary strip`);
    assert.match(source, /<StatRow>/, `${f} summary is not a stat row`);
  }
  const leads = await read('app/(tabs)/enquiries.tsx');
  // The lead counters double as quick filters.
  assert.match(leads, /<StatPill value=\{count\('NEW'\)\} label="New"[^\n]*onPress=\{toggle\('NEW'\)\}/);
});

test('the Business tab summarises listing status in one word', async () => {
  const { businessStatus } = await import('../services/business-status.mjs');
  assert.deepEqual(businessStatus({ live: true, records: [] }), ['Live', 'ok']);
  assert.deepEqual(businessStatus({ live: false, records: [{ status: 'REJECTED' }] }), ['Fix documents', 'bad']);
  assert.deepEqual(businessStatus({ live: false, records: [{ status: 'IN_REVIEW' }] }), ['In review', 'warn']);
  assert.deepEqual(businessStatus({ live: false, records: [] }), ['Not verified', 'neutral']);
  assert.deepEqual(businessStatus({ live: null, records: null }), ['Checking', 'neutral']);
});
