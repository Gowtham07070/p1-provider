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
  // Search finds a lead by what the partner can see: its place, the customer's need, its status.
  const searchNow = Date.parse('2026-12-16T00:00:00Z');
  const [lead] = view.leadItems([{ id: 'r1', status: 'PROVIDER_MATCHING', eventType: 'WEDDING', city: 'Bengaluru', locality: 'Indiranagar', requirements: 'Marigold stage' }],
    [{ id: 'i1', requestId: 'r1', status: 'INVITED', expiresAt: '2026-12-18T00:00:00Z', createdAt: '2026-12-15T00:00:00Z' }], []);
  for (const query of ['indiranagar', 'marigold', 'reply', '', '  ']) assert.equal(view.leadItemMatches(lead, query, searchNow), true, query);
  assert.equal(view.leadItemMatches(lead, 'catering', searchNow), false);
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
    // Bookings filters with a chip row (with counts) under the search instead of a summary strip; Messages is laid out as in the
    // customer app (search, then Keystone Support pinned) with none; Leads uses a two-way switch, then its groups as filter chips over
    // one list (the product owner: "make like filter to all, waiting, booked, past").
    if (f === 'enquiries' || f === 'bookings' || f === 'messages') continue;
    assert.match(source, /summary: ?/, `${f} has no summary strip`);
    assert.match(source, /<StatRow>/, `${f} summary is not a stat row`);
  }
  const leads = await read('app/(tabs)/enquiries.tsx');
  // Leads: one two-way switch (Invites | Quoted); inside each, the groups as filter chips (All first, then only the groups with leads,
  // each with its count), never stacked headings; no pills in its header.
  assert.match(leads, /<Segmented options=\{LEAD_SEGMENTS\} value=\{segment\} onChange=\{setSegment\}/);
  assert.match(leads, /const groups = sections\.filter\(section => section\.rows\.length > 0\);/);
  assert.match(leads, /<Chip label="All" count=\{allCount\} selected=\{chosen === 'ALL'\}/);
  assert.match(leads, /groups\.map\(section => <Chip key=\{section\.key\} label=\{section\.label\} count=\{section\.rows\.length\}/);
  assert.doesNotMatch(leads, /<StatPill/);
});

test('the Business tab summarises listing status in one word', async () => {
  const { businessStatus } = await import('../services/business-status.mjs');
  assert.deepEqual(businessStatus({ live: true, records: [] }), ['Live', 'ok']);
  assert.deepEqual(businessStatus({ live: false, records: [{ status: 'REJECTED' }] }), ['Fix documents', 'bad']);
  assert.deepEqual(businessStatus({ live: false, records: [{ status: 'IN_REVIEW' }] }), ['In review', 'warn']);
  assert.deepEqual(businessStatus({ live: false, records: [] }), ['Not verified', 'neutral']);
  assert.deepEqual(businessStatus({ live: null, records: null }), ['Checking', 'neutral']);
});


test('Leads puts each lead in one segment and group: what needs the partner first, won and lost leads out of the way', async () => {
  const view = await import('../services/tab-view.mjs');
  assert.equal(view.leadStage('NEW'), 'ACTION');
  assert.equal(view.leadStage('QUOTATION_PENDING'), 'ACTION');
  assert.equal(view.leadStage('AWAITING_CUSTOMER'), 'ACTIVE');
  assert.equal(view.leadStage('CONVERTED'), 'BOOKED');
  assert.equal(view.leadStage('SOMETHING_NEW'), 'ACTIVE');
  const now = Date.parse('2026-12-16T00:00:00Z');
  const at = hours => new Date(now + hours * 3_600_000).toISOString();
  const invite = (status, extra = {}) => ({ id: 'i', requestId: 'r', status, expiresAt: at(24), createdAt: at(-2), ...extra });
  // [what, request, invitation (none: the invitations loaded and there is none), booking, [segment, group]]
  const cases = [
    ['INVITED, open', {}, invite('INVITED'), null, ['invites', 'NEEDS']],
    ['VIEWED, open', {}, invite('VIEWED'), null, ['invites', 'NEEDS']],
    ['INTERESTED, open', {}, invite('INTERESTED'), null, ['invites', 'NEEDS']],
    ['question sent, open', {}, invite('CLARIFICATION_REQUESTED'), null, ['invites', 'WAITING']],
    ['INVITED, run out', {}, invite('INVITED', { expiresAt: at(-1) }), null, ['invites', 'PAST']],
    ['DECLINED', {}, invite('DECLINED'), null, ['invites', 'PAST']],
    ['INVITED on a CLOSED request', { status: 'CLOSED' }, invite('INVITED'), null, ['invites', 'PAST']],
    ['INVITED on a CONVERTED request (the server refuses quotes)', { status: 'CONVERTED' }, invite('INVITED'), null, ['invites', 'PAST']],
    ['CLOSED without a reply', {}, invite('CLOSED'), null, ['invites', 'PAST']],
    ['QUOTED, no booking: never Needs you', { status: 'QUOTATION_PENDING' }, invite('QUOTED'), null, ['quotes', 'WAITING']],
    ['CLOSED after a reply (lost)', {}, invite('CLOSED', { respondedAt: at(-1) }), null, ['quotes', 'PAST']],
    ['booking waiting on the partner', {}, invite('QUOTED'), { status: 'AWAITING_VENDOR', providerStatus: 'PENDING' }, ['quotes', 'NEEDS']],
    ['booking already answered', {}, invite('QUOTED'), { status: 'AWAITING_VENDOR', providerStatus: 'ACCEPTED' }, ['quotes', 'WAITING']],
    ['awaiting payment', {}, invite('QUOTED'), { status: 'AWAITING_PAYMENT' }, ['quotes', 'WAITING']],
    ['confirmed, event ahead', {}, invite('QUOTED'), { status: 'CONFIRMED', startAt: at(48) }, ['quotes', 'BOOKED']],
    ['confirmed, event over', {}, invite('QUOTED'), { status: 'CONFIRMED', startAt: at(-48) }, ['quotes', 'PAST']],
    ['completed', {}, invite('QUOTED'), { status: 'COMPLETED', startAt: at(-48) }, ['quotes', 'PAST']],
    ['a booking decides whatever the invitation says', {}, invite('INVITED'), { status: 'CONFIRMED', startAt: at(48) }, ['quotes', 'BOOKED']],
    ['no invitation (an older lead)', {}, undefined, null, ['quotes', 'WAITING']],
    // Nothing closes a request once its day goes by: a quote for a past day is over, not waiting (a day is over once it has ended).
    ['QUOTED, its day gone by', { eventDate: '2026-12-15' }, invite('QUOTED'), null, ['quotes', 'PAST']],
    ['QUOTED, its day is today', { eventDate: '2026-12-16' }, invite('QUOTED'), null, ['quotes', 'WAITING']],
    ['legacy CONVERTED, no booking', { status: 'CONVERTED' }, invite('QUOTED'), null, ['quotes', 'BOOKED']],
    ['legacy CONVERTED, its day gone by', { status: 'CONVERTED', eventDate: '2026-12-15' }, invite('QUOTED'), null, ['quotes', 'PAST']],
    ['CONVERTED, but this partner lost (invitation closed)', { status: 'CONVERTED' }, invite('CLOSED', { respondedAt: at(-1) }), null, ['quotes', 'PAST']],
    // A booking without dates is over once the request's day has ended.
    ['confirmed, no dates, request day gone by', { eventDate: '2026-12-15' }, invite('QUOTED'), { status: 'CONFIRMED' }, ['quotes', 'PAST']],
    ['confirmed, no dates, request day is today', { eventDate: '2026-12-16' }, invite('QUOTED'), { status: 'CONFIRMED' }, ['quotes', 'BOOKED']],
  ];
  for (const [what, request, inv, booking, expected] of cases) {
    const [item] = view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING', ...request }], inv ? [inv] : [], booking ? [{ id: 'b', inquiryId: 'r', ...booking }] : []);
    assert.deepEqual([view.leadSegment(item, now), view.leadGroup(item, now)], expected, what);
  }
  // A booked lead reads "Booked" (still once its day is over); a quote whose day went by, or one this partner lost, reads "Closed".
  const statusOf = (request, inv) => view.leadCard(view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING', ...request }], [inv], [])[0], now).status;
  assert.deepEqual(statusOf({ status: 'CONVERTED' }, invite('QUOTED')), ['Booked', 'ok']);
  assert.deepEqual(statusOf({ status: 'CONVERTED', eventDate: '2026-12-15' }, invite('QUOTED')), ['Booked', 'ok']);
  assert.deepEqual(statusOf({ status: 'CONVERTED' }, invite('CLOSED', { respondedAt: at(-1) })), ['Closed', 'neutral']);
  assert.deepEqual(statusOf({ eventDate: '2026-12-15' }, invite('QUOTED')), ['Closed', 'neutral']);
  assert.deepEqual(statusOf({ eventDate: '2026-12-16' }, invite('QUOTED')), ['Quoted', 'brand']);

  // One lead with several bookings: the newest by createdAt stands for it, so an old cancelled one never hides the confirmed one.
  const joined = (bookingRows, inviteRows = [invite('QUOTED')]) => view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING' }], inviteRows, bookingRows)[0];
  const rebooked = joined([
    { id: 'b-old', inquiryId: 'r', status: 'CANCELLED', createdAt: at(-10) },
    { id: 'b-new', inquiryId: 'r', status: 'CONFIRMED', createdAt: at(-5), startAt: at(48) },
    { id: 'b-oldest', inquiryId: 'r', status: 'EXPIRED', createdAt: at(-20) },
  ]);
  assert.equal(rebooked.booking.id, 'b-new');
  assert.deepEqual([view.leadSegment(rebooked, now), view.leadGroup(rebooked, now)], ['quotes', 'BOOKED']);
  // A tie (or no times) keeps the later one in the list; one without a time never replaces one with.
  assert.equal(joined([{ id: 't1', inquiryId: 'r', status: 'CANCELLED' }, { id: 't2', inquiryId: 'r', status: 'CONFIRMED' }]).booking.id, 't2');
  assert.equal(joined([{ id: 'dated', inquiryId: 'r', status: 'CONFIRMED', createdAt: at(-5) }, { id: 'undated', inquiryId: 'r', status: 'CANCELLED' }]).booking.id, 'dated');
  // A master booking ("MASTER:…") joins no lead, and adds none.
  const unjoined = view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING' }], [], [{ id: 'm', inquiryId: 'MASTER:r', status: 'CONFIRMED' }]);
  assert.deepEqual(unjoined.map(item => [item.id, item.booking]), [['r', undefined]]);
  // Two invitations to one request: the newest is used.
  const reinvited = joined([], [
    invite('DECLINED', { id: 'i-old', createdAt: at(-30) }), invite('INVITED', { id: 'i-new', createdAt: at(-2) }), invite('CLOSED', { id: 'i-oldest', createdAt: at(-60) }),
  ]);
  assert.equal(reinvited.invite.id, 'i-new');
  assert.deepEqual([view.leadSegment(reinvited, now), view.leadGroup(reinvited, now)], ['invites', 'NEEDS']);

  // The invitations did not load: the lead stays where new requests are (Waiting, or Past once closed), reads "Open" and opens the enquiry.
  const [unknown] = view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING' }], null, []);
  assert.equal(unknown.inviteUnknown, true);
  assert.deepEqual([view.leadSegment(unknown, now), view.leadGroup(unknown, now)], ['invites', 'WAITING']);
  const unknownCard = view.leadCard(unknown, now);
  assert.deepEqual(unknownCard.status, ['Open', 'brand']);
  assert.equal(unknownCard.action, null);
  assert.equal(unknownCard.open.kind, 'enquiry');
  assert.equal(view.leadGroup(view.leadItems([{ id: 'r', status: 'CLOSED' }], null, [])[0], now), 'PAST');
  // An invitation whose request did not load is still a lead, named by its request.
  assert.deepEqual(view.leadItems(undefined, [invite('INVITED', { requestId: 'gone' })], null).map(item => [item.id, view.leadSegment(item, now), view.leadGroup(item, now)]), [['gone', 'invites', 'NEEDS']]);

  // Two segments and their small group labels, in order.
  assert.deepEqual(view.LEAD_SEGMENTS.map(({ value, label }) => [value, label]), [['invites', 'Invites'], ['quotes', 'Quoted']]);
  assert.deepEqual(view.LEAD_GROUPS.invites.map(([, label]) => label), ['Needs you', 'Waiting', 'Past']);
  assert.deepEqual(view.LEAD_GROUPS.quotes.map(([, label]) => label), ['Needs you', 'Waiting', 'Booked', 'Past']);
  const ids = ['n-old', 'n-new', 'w', 'p-old', 'p-none', 'p-new', 'a-late', 'a-soon', 'q-stale', 'q-far', 'q-none', 'q-near', 'b', 'x-old', 'x-new'];
  const eventDates = { 'q-far': '2027-03-01', 'q-near': '2027-01-10', 'q-stale': '2026-09-01' };
  const invites = {
    'n-old': invite('INVITED', { createdAt: at(-30), expiresAt: at(18) }), 'n-new': invite('INVITED', { createdAt: at(-1), expiresAt: at(47) }),
    w: invite('CLARIFICATION_REQUESTED'),
    'p-old': invite('DECLINED', { createdAt: at(-100) }), 'p-none': invite('DECLINED', { createdAt: undefined, expiresAt: undefined }), 'p-new': invite('DECLINED', { createdAt: at(-50) }),
  };
  const bookings = {
    'a-late': { status: 'AWAITING_VENDOR', providerRespondBy: at(30) }, 'a-soon': { status: 'AWAITING_VENDOR', providerRespondBy: at(3) },
    b: { status: 'CONFIRMED', startAt: at(48) }, 'x-old': { status: 'COMPLETED', startAt: '2026-10-01T10:00:00Z' }, 'x-new': { status: 'COMPLETED', startAt: '2026-11-20T10:00:00Z' },
  };
  const items = view.leadItems(ids.map(id => ({ id, status: 'PROVIDER_MATCHING', eventDate: eventDates[id] })),
    ids.map(id => ({ ...(invites[id] ?? invite('QUOTED')), id: `i-${id}`, requestId: id })),
    Object.entries(bookings).map(([id, booking]) => ({ ...booking, id: `b-${id}`, inquiryId: id })));
  const shape = sections => sections.map(section => [section.key, section.rows.map(item => item.id)]);
  // Invites: newest first in every group; one without a time last.
  assert.deepEqual(shape(view.leadGroups(items, 'invites', now)), [['NEEDS', ['n-new', 'n-old']], ['WAITING', ['w']], ['PAST', ['p-new', 'p-old', 'p-none']]]);
  // Quoted: the soonest answer deadline, then the soonest event (one without a date last), then the latest past event first. A quote
  // whose day went by months ago is under Past, never at the top of Waiting.
  const quoted = view.leadGroups(items, 'quotes', now);
  assert.deepEqual(shape(quoted), [['NEEDS', ['a-soon', 'a-late']], ['WAITING', ['q-near', 'q-far', 'q-none']], ['BOOKED', ['b']], ['PAST', ['x-new', 'x-old', 'q-stale']]]);
  // Empty groups are left out.
  assert.deepEqual(shape(view.leadGroups(items.filter(item => item.id.startsWith('n-')), 'invites', now)), [['NEEDS', ['n-new', 'n-old']]]);
  // Long lists render in steps: the first rows across the groups, in order.
});

test('each lead card says what to do and by when, with a one-tap way to it', async () => {
  const view = await import('../services/tab-view.mjs');
  const now = Date.parse('2026-12-16T00:00:00Z');
  const at = hours => new Date(now + hours * 3_600_000).toISOString();
  const card = (status, hours, extra = {}, booking) => view.leadCard(view.leadItems([{ id: 'r', status: 'PROVIDER_MATCHING' }],
    [{ id: 'i', requestId: 'r', status, expiresAt: at(hours), createdAt: at(-1), ...extra }], booking ? [{ id: 'b', inquiryId: 'r', ...booking }] : [])[0], now);
  const reply = card('INVITED', 5.5);
  assert.deepEqual(reply.status, ['Reply in 5 h', 'warn']);
  assert.deepEqual(reply.action, { kind: 'reply', label: 'Reply' });
  assert.deepEqual(reply.open, { kind: 'invite', id: 'i' });
  const quote = card('INTERESTED', 72);
  assert.deepEqual(quote.status, ['Quote in 3 days', 'brand']);
  assert.deepEqual(quote.action, { kind: 'quote', label: 'Quote' });
  assert.deepEqual(card('VIEWED', 2).status, ['Reply in 2 h', 'bad']);
  const asked = card('CLARIFICATION_REQUESTED', 10);
  assert.deepEqual(asked.status, ['Question sent', 'warn']);
  assert.equal(asked.action, null);
  assert.deepEqual(card('INVITED', -1).status, ['Expired', 'neutral']);
  assert.equal(card('INVITED', -1).action, null);
  assert.deepEqual(card('DECLINED', 10).status, ['Declined', 'neutral']);
  const answer = card('QUOTED', 10, {}, { status: 'AWAITING_VENDOR', providerStatus: 'PENDING', agreedTotalPaise: 8_500_000 });
  assert.deepEqual(answer.status, ['Needs your answer', 'warn']);
  assert.equal(answer.fact, '₹85,000');
  assert.deepEqual(answer.action, { kind: 'answer', label: 'Answer' });
  assert.deepEqual(answer.open, { kind: 'booking', id: 'b' });
  // The agreed total only: no "paid", which the list cannot tell for every booking.
  const pay = card('QUOTED', 10, {}, { status: 'AWAITING_PAYMENT', agreementSnapshot: { totalAmount: 125000 } });
  assert.deepEqual(pay.status, ['Awaiting payment', 'brand']);
  assert.equal(pay.fact, '₹1,25,000');
  assert.doesNotMatch(pay.fact, /paid/i);
  assert.equal(pay.action, null);
  // The customer's priority boost is read out first; never as "paid to you".
  assert.equal(card('INVITED', 10, { boostPaise: 100_000 }).priority, 'Priority · ₹1,000');
  assert.equal(card('INVITED', 10).priority, '');
  const tab = await read('app/(tabs)/enquiries.tsx');
  assert.match(tab, /accessibilityLabel=\{\[card\.priority, card\.title, card\.date, card\.status\[0\], card\.fact\]\.filter\(Boolean\)\.join\(', '\)\}/);
  assert.match(tab, /action=\{card\.action \? \{ label: card\.action\.label, onPress: act \} : undefined\}/);
  assert.doesNotMatch(tab, /paid to you/);
});

test('the Leads tab is ordered switch, search, group filters, then one list, with no button at the bottom', async () => {
  const leads = await read('app/(tabs)/enquiries.tsx');
  const order = ['<Segmented options={LEAD_SEGMENTS}', '<Field label="Search leads" hideLabel', '<ChipRow>', '<LeadCard key='].map(mark => leads.indexOf(mark));
  assert.ok(order.every(at => at > 0), 'a part of the Leads layout is missing');
  assert.deepEqual([...order].sort((x, y) => x - y), order, 'the Leads layout is out of order');
  // A search only once the list is long; groups are filters over one list, never headings (small or big).
  assert.match(leads, /\{searchable \? \(/);
  assert.doesNotMatch(leads, /SectionHeading|GroupLabel/);
  // All keeps the groups' order (what needs the partner first); a filter that empties falls back to All.
  assert.match(leads, /\(chosen === 'ALL' \? groups : groups\.filter\(section => section\.key === chosen\)\)\.flatMap\(section => section\.rows\)/);
  assert.match(leads, /const chosen = filter !== 'ALL' && !groups\.some\(section => section\.key === filter\) \? 'ALL' : filter;/);
  // The Invites segment replaces the invitations cell; partners cannot post requests, so there is no bottom button.
  assert.doesNotMatch(leads, /title="Lead invitations"/);
  assert.doesNotMatch(leads, /footer=/);
  // Long lists render in steps; both segments stay mounted, so each keeps its search and place.
  assert.match(leads, /rows\.slice\(0, shown\)\.map\(item => <LeadCard /);
  assert.match(leads, /display: 'none'/);
});

test('the Leads tab works its groups and deadlines out again on every visit, and never shows a failed check as none', async () => {
  const leads = await read('app/(tabs)/enquiries.tsx');
  // One time for the whole tab, taken on every visit and pull (before any read, so it moves on even when every read fails), and used
  // by the groups and every card: an invitation that ran out leaves "Needs you" even offline.
  assert.match(leads, /useFocusEffect\(useCallback\(\(\) => \{\n\s*const controller = new AbortController\(\);\n\s*const owner = user\?\.id;\n\s*setNow\(Date\.now\(\)\);/);
  assert.equal(leads.match(/Date\.now\(\)/g)?.length, 2, 'the time is read only when it is taken (no card or group reads its own)');
  assert.match(leads, /\[all, query, kind, now\]\)/);
  assert.match(leads, /<LeadCard key=\{item\.id\} item=\{item\} now=\{now\} \/>/);
  assert.match(leads, /const card = leadCard\(item, now\);/);
  // The invitations did not load: an empty segment says so (and why) in place of "No invites yet" or "Nothing quoted yet", as the
  // customer app; the banner shows only over leads that did load.
  assert.match(leads, /setInviteError\(friendlyError\(cause\)\)/);
  const failed = leads.indexOf(": invitesFailed ? <LoadError title={kind === 'invites' ? 'Invites didn’t load' : 'Quotes didn’t load'} error={inviteError} onRetry={onRetry} />");
  assert.ok(failed > 0, 'an empty segment does not say the invitations failed');
  assert.ok(failed < leads.indexOf('title="No invites yet"') && failed < leads.indexOf('title="Nothing quoted yet"'), 'the failure must come before the empty states');
  assert.match(leads, /invitesFailed && bySegment\[segment\]\.length \? 'Invites didn’t load\. Pull to refresh\.' : ''/);
  // The placeholders are hidden from screen readers; their box says what is loading.
  assert.match(leads, /<View accessibilityLabel="Loading your leads" style=/);
});

test('a lead card is two lines: what and where with the date on the right, then the status and one fact', async () => {
  const view = await import('../services/tab-view.mjs');
  const now = Date.parse('2026-12-16T00:00:00Z');
  assert.equal(view.leadDay({ request: { eventDate: '2026-12-30' } }, now), 'Wed 30 Dec');
  assert.match(view.leadDay({ request: { eventDate: '2027-12-30' } }, now), / 2027$/, 'the year only when it is far off');
  assert.equal(view.leadDay({}, now), '');
  // The event day is a calendar day, never shifted by a time zone.
  assert.equal(view.leadDay({ request: { eventDate: '2026-12-30T00:00:00.000Z' } }, now), 'Wed 30 Dec');
  // A booking's start is read in the booking's own zone: 1 am on the 30th in India, still the 29th in UTC.
  assert.equal(view.leadDay({ request: { id: 'r' }, booking: { startAt: '2026-12-29T19:30:00Z', timeZone: 'Asia/Kolkata' } }, now), 'Wed 30 Dec');
  const request = { id: 'r', status: 'QUOTATION_PENDING', eventType: 'WEDDING', locality: 'Indiranagar', city: 'Bengaluru', budgetMin: '50000', budgetMax: '80000' };
  const invite = status => ({ id: 'i', requestId: 'r', status, expiresAt: '2026-12-18T00:00:00Z' });
  const invited = view.leadCard(view.leadItems([request], [invite('INVITED')], [])[0], now);
  assert.equal(invited.title, 'Wedding · Indiranagar');
  assert.equal(invited.fact, '₹50,000 – ₹80,000');
  // Once quoted, the customer's budget says it is the budget, so it is never read as the quote.
  const quoted = view.leadCard(view.leadItems([{ ...request, budgetMin: null }], [invite('QUOTED')], [])[0], now);
  assert.deepEqual(quoted.status, ['Quoted', 'brand']);
  assert.equal(quoted.fact, 'Budget up to ₹80,000');
  const whole = { id: 'e', status: 'PROVIDER_MATCHING', groupRole: 'MANAGER', bundle: [{ title: 'Decor' }, { title: 'Catering' }, { title: 'Music' }], locality: 'Whitefield' };
  assert.equal(view.leadCard(view.leadItems([whole], [], [])[0], now).title, 'Whole event · 3 services · Whitefield');
  const leads = await read('app/(tabs)/enquiries.tsx');
  assert.match(leads, /<ListRow icon=\{categoryIcon\(card\.base\)\} tone=\{card\.tone\} title=\{card\.title\} right=\{card\.date \|\| undefined\} status=\{card\.status\} fact=\{card\.fact \|\| undefined\}/);
  const row = await read('ui/ListRow.tsx');
  assert.match(row, /\{status \? \(\s*<View style=\{styles\.status\}>/);
  // The small button sits beside the row's own button, not inside it, so screen readers reach it; it takes the chevron's place.
  assert.match(row, /<\/Pressable>\s*\{action \?/);
  assert.match(row, /\{action \? null : <Icon name="chev"/);
});

test('the Business status pills show at once: shared with Today, remembered per account, and never shift the page', async () => {
  const [loader, business, today, auth] = await Promise.all(['services/business-snapshot.ts', 'app/(tabs)/profile.tsx', 'app/(tabs)/dashboard.tsx', 'providers/AuthProvider.tsx'].map(read));
  // The photo check starts alongside the profile, not after it, and two screens asking at once share one request.
  assert.ok(loader.indexOf('providerPortfolio.photos()') < loader.indexOf('providerProfile.mine()'), 'photos should start before the profile answers');
  assert.match(loader, /if \(pending\) return pending;/);
  assert.match(loader, /if \(owner !== userId\) \{ owner = userId; last = undefined; pending = null; \}/);
  // Both screens use it; the Business tab starts from the last figures.
  assert.match(business, /useState<BusinessSnapshot \| undefined>\(\(\) => businessSnapshot\.cached\(user\?\.id\)\)/);
  assert.match(today, /businessSnapshot\.load\(owner/);
  // Placeholders the size of the pills hold their place until the first figures arrive.
  assert.match(business, /<Skeleton width=\{118\} height=\{32\} radius=\{16\} \/><Skeleton width=\{112\} height=\{32\} radius=\{16\} \/>/);
  // Signing out, in or a lapsed session forgets it.
  assert.equal(auth.match(/inviteCache\.clear\(\); businessSnapshot\.clear\(\);/g)?.length, 3);
});

test('Your quotes groups quotes by stage, counts each filter and reads statuses plainly', async () => {
  const view = await import('../services/quote-view.mjs');
  assert.deepEqual(view.QUOTE_FILTERS.map(([key]) => key), ['ALL', 'DRAFT', 'SENT', 'ACCEPTED', 'CLOSED']);
  assert.equal(view.quoteStage('VIEWED'), 'SENT');
  assert.equal(view.quoteStage('SUPERSEDED'), 'CLOSED');
  assert.deepEqual(view.quoteStatus('VIEWED'), ['Seen by customer', 'brand']);
  // The customer approves or declines a quote, the same words as on its card in the chat.
  assert.deepEqual(view.quoteStatus('SELECTED'), ['Approved', 'ok']);
  // Declined reads in red, wherever a quote's status shows.
  assert.deepEqual(view.quoteStatus('REJECTED'), ['Declined', 'bad']);
  // SUPERSEDED: the customer approved another vendor's quote (its card in the chat says the same), not a newer version of this one.
  assert.deepEqual(view.quoteStatus('SUPERSEDED'), ['Another quote chosen', 'neutral']);
  assert.equal(view.QUOTE_FILTERS.find(([key]) => key === 'ACCEPTED')[1], 'Approved');
  const rows = [
    { id: 'a', status: 'DRAFT', createdAt: '2026-12-01' }, { id: 'b', status: 'SENT', createdAt: '2026-12-02' },
    { id: 'c', status: 'VIEWED', createdAt: '2026-12-05' }, { id: 'd', status: 'REJECTED', createdAt: '2026-11-01' },
  ];
  assert.deepEqual(view.quoteCounts(rows), { ALL: 4, DRAFT: 1, SENT: 2, ACCEPTED: 0, CLOSED: 1 });
  assert.deepEqual(view.quoteSections(rows).map(s => [s.key, s.rows.map(r => r.id)]), [['DRAFT', ['a']], ['SENT', ['c', 'b']], ['CLOSED', ['d']]]);
  const now = Date.parse('2026-12-16T00:00:00Z');
  assert.equal(view.quoteValidity({ validUntil: '2027-01-12T00:00:00Z' }, now), 'Valid until 12 Jan');
  assert.equal(view.quoteMatches({ status: 'VIEWED', label: 'Catering', customer: 'Rahul' }, 'seen'), true);
  assert.equal(view.quoteMatches({ status: 'DRAFT', label: 'Catering' }, 'wedding'), false);
});

test('Your quotes follows the standard screen layout and loads with placeholder rows, not a spinner', async () => {
  const quotes = await read('app/quotations/index.tsx');
  assert.match(quotes, /<Screen header=\{\{ kind: 'back', backLabel: 'Back', title: 'Your quotes', sub \}\}/);
  assert.match(quotes, /<Field label="Search quotes" hideLabel/);
  assert.match(quotes, /<ChipRow>\s*\{QUOTE_FILTERS\.map/);
  assert.match(quotes, /<Loadable loading=\{!data && !error\} skeleton=\{/);
  assert.doesNotMatch(quotes, /<Loading |ScreenHeader|BackLink|FilterChip/);
});

test('Assignments groups work by stage and reads statuses and jobs plainly', async () => {
  const view = await import('../services/assignment-view.mjs');
  assert.deepEqual(view.ASSIGNMENT_FILTERS.map(([key]) => key), ['ALL', 'ACTION', 'ACCEPTED', 'DONE', 'CLOSED']);
  assert.equal(view.assignmentStage('ASSIGNED'), 'ACTION');
  assert.equal(view.assignmentStage('REPLACED'), 'CLOSED');
  assert.deepEqual(view.assignmentStatus('PENDING'), ['New offer', 'warn']);
  assert.deepEqual(view.assignmentStatus('REPLACED'), ['Given to another partner', 'neutral']);
  assert.equal(view.assignmentJob({ eventService: { title: 'Stage decor' } }), 'Stage decor');
  assert.equal(view.assignmentJob({ role: 'LEAD_EVENT_MANAGER' }), 'Lead event manager');
  const rows = [
    { id: 'a', status: 'PENDING', event: { eventDate: '2027-02-01' } }, { id: 'b', status: 'ASSIGNED', event: { eventDate: '2027-01-05' } },
    { id: 'c', status: 'ACCEPTED', event: {} }, { id: 'd', status: 'COMPLETED', event: { eventDate: '2026-10-01' } }, { id: 'e', status: 'COMPLETED', event: { eventDate: '2026-11-01' } },
  ];
  assert.deepEqual(view.assignmentCounts(rows), { ALL: 5, ACTION: 2, ACCEPTED: 1, DONE: 2, CLOSED: 0 });
  assert.deepEqual(view.assignmentSections(rows).map(s => [s.key, s.rows.map(r => r.id)]), [['ACTION', ['b', 'a']], ['ACCEPTED', ['c']], ['DONE', ['e', 'd']]]);
  assert.equal(view.assignmentMatches({ status: 'PENDING', event: { name: 'Rao wedding' } }, 'new offer'), true);
});

test('Assignments follows the standard screen layout and loads with placeholder rows, not a spinner', async () => {
  const screen = await read('app/assignments/index.tsx');
  assert.match(screen, /<Screen header=\{\{ kind: 'back', backLabel: 'Back', title: 'Assignments', sub \}\}/);
  assert.match(screen, /<Field label="Search assignments" hideLabel/);
  assert.match(screen, /<ChipRow>\s*\{ASSIGNMENT_FILTERS\.map/);
  assert.match(screen, /<Loadable loading=\{!data && !error\} skeleton=\{/);
  assert.match(screen, /useEventRealtime\(user\?\.id/);
  assert.doesNotMatch(screen, /<Loading |ScreenHeader|BackLink|FilterChip/);
});

test('Tasks groups work in the order it is done and says deadlines in words', async () => {
  const view = await import('../services/task-view.mjs');
  assert.deepEqual(view.TASK_FILTERS.map(([key]) => key), ['ALL', 'BLOCKED', 'DOING', 'TODO', 'DONE', 'CANCELLED']);
  assert.deepEqual(view.taskStatus('BLOCKED'), ['Blocked', 'bad']);
  const now = new Date(2026, 11, 16, 8, 0);
  const at = (d, h = 10) => new Date(2026, 11, d, h, 0).toISOString();
  assert.deepEqual(view.taskDue({ status: 'PENDING', dueAt: at(15) }, now), { text: 'Overdue (was due 15 Dec)', tone: 'bad' });
  assert.deepEqual(view.taskDue({ status: 'PENDING', dueAt: at(17) }, now), { text: 'Due tomorrow', tone: 'warn' });
  assert.equal(view.taskDue({ status: 'PENDING' }, now).text, 'No deadline');
  assert.equal(view.taskDue({ status: 'CANCELLED', dueAt: at(15) }, now).text, '');
  const rows = [
    { task: { id: 'a', status: 'PENDING', dueAt: at(20) } }, { task: { id: 'b', status: 'PENDING', dueAt: at(18) } }, { task: { id: 'c', status: 'PENDING' } },
    { task: { id: 'd', status: 'BLOCKED' } }, { task: { id: 'e', status: 'COMPLETED', completedAt: at(10) } }, { task: { id: 'f', status: 'COMPLETED', completedAt: at(12) } },
  ];
  assert.deepEqual(view.taskCounts(rows), { ALL: 6, BLOCKED: 1, DOING: 0, TODO: 3, DONE: 2, CANCELLED: 0 });
  assert.deepEqual(view.taskSections(rows).map(s => [s.key, s.rows.map(r => r.task.id)]), [['BLOCKED', ['d']], ['TODO', ['b', 'a', 'c']], ['DONE', ['f', 'e']]]);
});

test('Tasks follows the standard screen layout and loads with placeholder rows, not a spinner', async () => {
  const screen = await read('app/tasks.tsx');
  assert.match(screen, /<Screen header=\{\{ kind: 'back', backLabel: 'Back', title: 'Tasks', sub \}\}/);
  assert.match(screen, /<Field label="Search tasks" hideLabel/);
  assert.match(screen, /<ChipRow>\s*\{TASK_FILTERS\.map/);
  assert.match(screen, /<Loadable loading=\{!data && !error\} skeleton=\{/);
  assert.match(screen, /useEventRealtime\(user\?\.id/);
  assert.doesNotMatch(screen, /<Loading |ScreenHeader|BackLink|FilterChip/);
});

test('Bookings is laid out like Leads: search, group filters with counts, grouped rows with the status beneath', async () => {
  const screen = await read('app/(tabs)/bookings.tsx');
  assert.match(screen, /<Field label="Search bookings" hideLabel/);
  assert.match(screen, /<ChipRow>\s*\{BOOKING_FILTERS\.map/);
  assert.doesNotMatch(screen, /<StatPill/);
  assert.match(screen, /<View style=\{styles\.tag\}><Tag label=\{label\} tone=\{tone\} \/><\/View>/);
  // No "Related" section: quotes are reached from Today and Business.
  assert.doesNotMatch(screen, /title="Related"|title="Your quotes"/);
  const view = await import('../services/booking-view.mjs');
  assert.deepEqual(view.BOOKING_FILTERS.map(([key]) => key), ['ALL', 'answer', 'upcoming', 'past']);
  assert.equal(view.bookingTitle({ agreementSnapshot: { items: [{ title: 'Wedding decor' }] } }), 'Wedding decor');
  assert.equal(view.bookingTitle({}), 'Booking request');
  assert.equal(view.bookingWho({ customer: { name: 'Meera' }, city: 'Bengaluru' }), 'Meera · Bengaluru');
  assert.equal(view.bookingMatches({ status: 'CONFIRMED', customer: { name: 'Meera' } }, 'confirmed'), true);
  assert.equal(view.bookingMatches({ status: 'CONFIRMED' }, 'mysuru'), false);
});

test('a lead is titled by its category, else its event type in words', async () => {
  const { leadTitle } = await import('../services/tab-view.mjs');
  assert.equal(leadTitle({ category: { name: 'Wedding decor' }, eventType: 'WEDDING' }), 'Wedding decor');
  assert.equal(leadTitle({ eventType: 'BIRTHDAY_PARTY' }), 'Birthday party');
  assert.equal(leadTitle({}), 'Event enquiry');
});

test('new leads are at the top everywhere in the partner app', async () => {
  const dashboard = await readFile(new URL('../app/(tabs)/dashboard.tsx', import.meta.url), 'utf8');
  assert.match(dashboard, /\.sort\(\(a, b\) => Date\.parse\(b\.createdAt\) - Date\.parse\(a\.createdAt\)\)/, 'Today: open leads newest first');
  const view = await import('../services/tab-view.mjs');
  const now = Date.parse('2026-12-16T00:00:00Z');
  const at = hours => new Date(now + hours * 3_600_000).toISOString();
  // Two open invitations with 48 h windows: the newer one runs out later, and still comes first.
  const open = view.leadItems([], [
    { id: 'old', requestId: 'r-old', status: 'INVITED', createdAt: at(-30), expiresAt: at(18) },
    { id: 'new', requestId: 'r-new', status: 'INVITED', createdAt: at(-1), expiresAt: at(47) },
  ], []);
  const [needs] = view.leadGroups(open, 'invites', now);
  assert.equal(needs.label, 'Needs you');
  assert.deepEqual(needs.rows.map(item => item.invite.id), ['new', 'old'], 'Leads tab: Needs you');
  const past = view.leadItems([], [
    { id: 'old', requestId: 'r-old', status: 'DECLINED', createdAt: at(-90), expiresAt: at(-42) },
    { id: 'new', requestId: 'r-new', status: 'DECLINED', createdAt: at(-60), expiresAt: at(-12) },
  ], []);
  assert.deepEqual(view.leadGroups(past, 'invites', now)[0].rows.map(item => item.invite.id), ['new', 'old'], 'Leads tab: Past');
});

test('a lead still waiting on the partner\'s reply needs action, so a request that was just sent sits at the top', async () => {
  const view = await import('../services/tab-view.mjs');
  const now = Date.parse('2026-12-27T13:00:00Z');
  const soon = '2026-12-29T12:00:00Z'; const gone = '2026-12-27T12:00:00Z';
  // The server calls a just-sent request "Matching" (PROVIDER_MATCHING); the partner's invitation says it waits on them.
  assert.equal(view.leadStage('PROVIDER_MATCHING'), 'ACTIVE');
  for (const status of ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED']) assert.equal(view.leadStage('PROVIDER_MATCHING', { status, expiresAt: soon }, now), 'ACTION', status);
  assert.equal(view.leadStage('PROVIDER_MATCHING', { status: 'QUOTED', expiresAt: soon }, now), 'ACTIVE', 'quote sent: waiting on the customer');
  assert.equal(view.leadStage('PROVIDER_MATCHING', { status: 'INVITED', expiresAt: gone }, now), 'ACTIVE', 'ran out');
  assert.equal(view.leadStage('CLOSED', { status: 'INVITED', expiresAt: soon }, now), 'CLOSED');
  assert.equal(view.leadStage('CONVERTED', { status: 'INVITED', expiresAt: soon }, now), 'BOOKED');
  // On the Leads tab the partner's invitation decides: a just-sent request ("Matching") or one with quotes pending ("Quote pending")
  // that still waits on this partner is under Invites · Needs you, and its card says what to do, not the request's status.
  for (const status of ['PROVIDER_MATCHING', 'QUOTATION_PENDING']) {
    const [item] = view.leadItems([{ id: 'r', status, createdAt: '2026-12-27T12:33:00Z' }],
      [{ id: 'i', requestId: 'r', status: 'INVITED', expiresAt: soon, createdAt: '2026-12-27T12:33:00Z' }], []);
    assert.deepEqual([view.leadSegment(item, now), view.leadGroup(item, now)], ['invites', 'NEEDS'], status);
    const [label] = view.leadCard(item, now).status;
    assert.match(label, /^Reply in /, status);
    assert.doesNotMatch(label, /Matching|Quote pending/, status);
  }
  const tab = await read('app/(tabs)/enquiries.tsx');
  assert.match(tab, /leadItems\(data, invites, booked\)/);
});
