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
    // Leads, Bookings and Messages filter with a chip row (with counts) under the search instead of a summary strip.
    if (f === 'enquiries' || f === 'bookings' || f === 'messages') continue;
    assert.match(source, /summary: ?/, `${f} has no summary strip`);
    assert.match(source, /<StatRow>/, `${f} summary is not a stat row`);
  }
  const leads = await read('app/(tabs)/enquiries.tsx');
  // Leads filters once, with the chip row under the search; its header carries no duplicate pills.
  // The filters sit on one line that scrolls sideways.
  assert.match(leads, /<ChipRow>\s*\{LEAD_FILTERS\.map/);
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


test('Leads groups leads by stage, counts each filter and sorts open leads soonest first', async () => {
  const view = await import('../services/tab-view.mjs');
  assert.deepEqual(view.LEAD_FILTERS.map(([key]) => key), ['ALL', 'ACTION', 'ACTIVE', 'BOOKED', 'CLOSED']);
  assert.equal(view.leadStage('NEW'), 'ACTION');
  assert.equal(view.leadStage('QUOTATION_PENDING'), 'ACTION');
  assert.equal(view.leadStage('AWAITING_CUSTOMER'), 'ACTIVE');
  assert.equal(view.leadStage('CONVERTED'), 'BOOKED');
  assert.equal(view.leadStage('SOMETHING_NEW'), 'ACTIVE');
  const rows = [
    { id: 'a', status: 'NEW', eventDate: '2027-01-05', createdAt: '2026-12-20T10:00:00Z' }, { id: 'b', status: 'QUOTATION_PENDING', eventDate: '2027-06-01', createdAt: '2026-12-27T12:00:00Z' },
    { id: 'c', status: 'NEW', eventDate: '2027-02-01' },
    { id: 'd', status: 'CONVERTED', createdAt: '2026-11-01T10:00:00Z' }, { id: 'e', status: 'CONVERTED', createdAt: '2026-12-01T10:00:00Z' }, { id: 'f', status: 'CLOSED' },
  ];
  assert.deepEqual(view.leadCounts(rows), { ALL: 6, ACTION: 3, ACTIVE: 0, BOOKED: 2, CLOSED: 1 });
  // Stage order, empty stages left out; in every stage the newest request first (whatever its event date), one without a time last.
  assert.deepEqual(view.leadSections(rows).map(section => [section.key, section.rows.map(row => row.id)]), [['ACTION', ['b', 'a', 'c']], ['BOOKED', ['e', 'd']], ['CLOSED', ['f']]]);
});

test('the lead invitations card says how many are open and when the first reply is due', async () => {
  const { invitationSummary } = await import('../services/tab-view.mjs');
  const now = Date.parse('2026-12-16T00:00:00Z');
  const at = hours => new Date(now + hours * 3_600_000).toISOString();
  assert.deepEqual(invitationSummary([{ status: 'INVITED', expiresAt: at(5.5) }, { status: 'VIEWED', expiresAt: at(50) }, { status: 'DECLINED', expiresAt: at(9) }, { status: 'INVITED', expiresAt: at(-1) }], now),
    { open: 2, text: 'First reply due in 5 hours', urgent: true });
  assert.deepEqual(invitationSummary([{ status: 'INTERESTED', expiresAt: at(72) }], now), { open: 1, text: 'Reply due in 3 days', urgent: false });
  assert.equal(invitationSummary([], now).open, 0);
});

test('the Leads tab is ordered invitations, search, stage filters with counts, then stage sections', async () => {
  const leads = await read('app/(tabs)/enquiries.tsx');
  const order = ['title="Lead invitations"', '<Field label="Search leads" hideLabel', '<ChipRow>', '{sections.map(section'].map(mark => leads.indexOf(mark));
  assert.ok(order.every(at => at > 0), 'a part of the Leads layout is missing');
  assert.deepEqual([...order].sort((x, y) => x - y), order, 'the Leads layout is out of order');
  assert.match(leads, /<Chip key=\{value\} label=\{label\} count=\{data \? counts\[value\] : undefined\}/);
  assert.match(leads, /leadSections\(rows\.slice\(0, shown\), inviteOf\)/);
});

test('a lead row shows who and where, and a short event date with the year only when it is not this year', async () => {
  const { leadWho, leadWhen } = await import('../services/tab-view.mjs');
  assert.equal(leadWho({ customer: { name: 'Rahul Menon' }, locality: 'Whitefield', city: 'Bengaluru' }), 'Rahul Menon · Whitefield, Bengaluru');
  assert.equal(leadWho({ city: 'Mysuru' }), 'Mysuru');
  const now = new Date('2026-12-16T00:00:00Z');
  assert.equal(leadWhen({ eventDate: '2026-12-24' }, now), '24 Dec');
  assert.equal(leadWhen({ eventDate: '2027-01-09' }, now), '9 Jan 2027');
  assert.equal(leadWhen({}, now), '');
  const leads = await read('app/(tabs)/enquiries.tsx');
  // The status sits under the text, not beside it, so a long status never squeezes the lead's details.
  assert.match(leads, /<View style=\{styles\.tag\}><Tag label=\{label\} tone=\{tone\} \/><\/View>/);
  assert.match(leads, /section\.rows\.map\(item => <LeadRow /);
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
  assert.deepEqual(view.quoteStatus('SELECTED'), ['Accepted', 'ok']);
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
  const rows = [{ id: 'old', status: 'NEW', createdAt: '2026-12-01T00:00:00Z' }, { id: 'new', status: 'NEW', createdAt: '2026-12-27T00:00:00Z' }];
  assert.deepEqual(view.leadSections(rows)[0].rows.map(row => row.id), ['new', 'old'], 'Enquiries tab');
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
  const far = '2099-01-01T00:00:00Z';
  const rows = [
    { id: 'quote', status: 'QUOTATION_PENDING', createdAt: '2026-12-26T05:58:00Z' },
    { id: 'just-sent', status: 'PROVIDER_MATCHING', createdAt: '2026-12-27T12:33:00Z' },
    { id: 'quoted', status: 'PROVIDER_MATCHING', createdAt: '2026-12-27T12:40:00Z' },
  ];
  const invites = { 'just-sent': { status: 'INVITED', expiresAt: far }, quoted: { status: 'QUOTED', expiresAt: far } };
  const inviteOf = row => invites[row.id];
  assert.deepEqual(view.leadSections(rows, inviteOf).map(s => [s.key, s.rows.map(r => r.id)]), [['ACTION', ['just-sent', 'quote']], ['ACTIVE', ['quoted']]]);
  assert.equal(view.leadCounts(rows, inviteOf).ACTION, 2);
  const tab = await read('app/(tabs)/enquiries.tsx');
  assert.match(tab, /leadSections\(rows\.slice\(0, shown\), inviteOf\)/);
  assert.match(tab, /leadCounts\(searched, inviteOf\)/);
  assert.match(tab, /replyDue\(invite\) && leadStage\(item\.status\) !== 'ACTION' \? inviteStatus\(invite\)/, 'the tag says "New", not "Matching"');
});
