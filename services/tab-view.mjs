/**
 * How the Leads and Messages tabs describe their rows. Kept free of React Native so it can be unit tested.
 */
import { bookingId, bookingStatus, bookingTotal, DEFAULT_TIME_ZONE, needsAnswer } from './booking-view.mjs';
import { inviteBudget, inviteGuests, invitePriority, inviteStatus, inviteTitle, isFullEvent, timeLeft } from './lead-invitation-view.mjs';

/** Lead (enquiry) statuses as a partner reads them, with the tag colour. */
const LEAD_STATUS = {
  NEW: ['New', 'brand'], ASSIGNED: ['Assigned', 'brand'], AWAITING_CUSTOMER: ['Waiting for customer', 'neutral'],
  QUALIFIED: ['Qualified', 'brand'], PROVIDER_MATCHING: ['Matching', 'brand'], QUOTATION_PENDING: ['Quote pending', 'warn'],
  CONVERTED: ['Booked', 'ok'], CLOSED: ['Closed', 'neutral'],
};
export function leadStatus(status) {
  return LEAD_STATUS[status] ?? [String(status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

/**
 * The stages a partner sorts leads by. Each groups the server's statuses into what it means for the partner: something to do now,
 * something moving along, work won, or a lead that ended. A status the app does not know yet counts as in progress.
 */
export const LEAD_STAGES = [
  ['ACTION', 'Needs action', ['NEW', 'QUOTATION_PENDING']],
  ['ACTIVE', 'In progress', ['QUALIFIED', 'PROVIDER_MATCHING', 'ASSIGNED', 'AWAITING_CUSTOMER']],
  ['BOOKED', 'Booked', ['CONVERTED']],
  ['CLOSED', 'Closed', ['CLOSED']],
];
/** Invitation statuses that still wait on the partner's reply. */
const AWAITING_REPLY = ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED'];
/** The partner's invitation to this lead, when it still waits on their reply and has not run out. */
export function replyDue(invite, now = Date.now()) {
  return !!invite && AWAITING_REPLY.includes(invite.status) && Date.parse(invite.expiresAt ?? '') > now;
}
/**
 * A lead's stage. With the partner's own invitation (`invite`), a lead still waiting on their reply needs action whatever the request's
 * overall status says: a request that was just sent reads "Matching" on the server while vendors are asked, and it belongs at the top.
 */
export function leadStage(status, invite, now = Date.now()) {
  if (status !== 'CONVERTED' && status !== 'CLOSED' && replyDue(invite, now)) return 'ACTION';
  return LEAD_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'ACTIVE';
}

/** What a lead is: its category, else its event type in words ("BIRTHDAY_PARTY" → "Birthday party"); partners are sent the type only. */
export function leadTitle(item) {
  const category = item?.category?.name?.trim();
  if (category) return category;
  const kind = typeof item?.eventType === 'string' ? item.eventType.trim() : '';
  return kind ? kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase().replaceAll('_', ' ') : 'Event enquiry';
}

/*
 * The Leads tab, laid out like the customer app's "Bookings and requests": a two-way switch (Invites | Quoted), small group labels
 * ("Needs you", "Waiting", "Booked", "Past") and a compact two-line card per lead. Each lead is ONE item (its request, this partner's
 * invitation to it and its newest booking), so it sits in exactly one segment and one group.
 */

/** The two segments: what the partner has not quoted yet, and what they quoted (or that became a booking). */
export const LEAD_SEGMENTS = [{ value: 'invites', label: 'Invites' }, { value: 'quotes', label: 'Quoted' }];
/** The groups of each segment, in the order they show. Empty groups are left out. */
export const LEAD_GROUPS = {
  invites: [['NEEDS', 'Needs you'], ['WAITING', 'Waiting'], ['PAST', 'Past']],
  quotes: [['NEEDS', 'Needs you'], ['WAITING', 'Waiting'], ['BOOKED', 'Booked'], ['PAST', 'Past']],
};

const time = value => { if (typeof value !== 'string' || !value) return null; const at = Date.parse(value); return Number.isNaN(at) ? null : at; };
const words = value => (typeof value === 'string' ? value.trim() : '');

/**
 * One item per lead: every request, joined with this partner's invitation to it (`requestId`) and its newest booking (`inquiryId`), plus
 * one item per invitation whose request did not load (its id is the request id). Any list may be missing (undefined or null). Without the
 * invitations (`invites` not a list: they failed to load) a lead has `inviteUnknown`, as we cannot tell where it stands for this partner.
 */
export function leadItems(requests, invites, bookings) {
  const newest = (map, key, row) => {
    const previous = map.get(key);
    // The newest by createdAt; a tie (or no times) keeps the later one in the list, one without a time never replaces one with.
    if (!previous || (time(row?.createdAt) ?? -Infinity) >= (time(previous?.createdAt) ?? -Infinity)) map.set(key, row);
  };
  const inviteOf = new Map();
  for (const invite of Array.isArray(invites) ? invites : []) if (invite && typeof invite.requestId === 'string' && invite.requestId) newest(inviteOf, invite.requestId, invite);
  // Master bookings carry "MASTER:..." or the event's id: they join only a lead with that exact id.
  const bookingOf = new Map();
  for (const booking of Array.isArray(bookings) ? bookings : []) if (booking && typeof booking.inquiryId === 'string' && booking.inquiryId) newest(bookingOf, booking.inquiryId, booking);
  const unknown = !Array.isArray(invites);
  const item = (id, request, invite) => {
    const out = { id };
    if (request) out.request = request;
    if (invite) out.invite = invite;
    const booking = bookingOf.get(id);
    if (booking) out.booking = booking;
    if (unknown && !invite) out.inviteUnknown = true;
    return out;
  };
  const items = [];
  const seen = new Set();
  for (const request of Array.isArray(requests) ? requests : []) {
    if (!request || typeof request.id !== 'string' || !request.id || seen.has(request.id)) continue;
    seen.add(request.id);
    items.push(item(request.id, request, inviteOf.get(request.id)));
  }
  for (const [requestId, invite] of inviteOf) if (!seen.has(requestId)) items.push(item(requestId, undefined, invite));
  return items;
}

/** What the lead is about: the request, else the copy of it sent with the invitation. */
const sourceOf = item => item?.request ?? item?.invite?.requestSnapshot ?? {};
/** The server refuses quotes on a closed or converted request. */
const requestDone = item => item?.request?.status === 'CLOSED' || item?.request?.status === 'CONVERTED';
const inviteOpen = (invite, now) => (time(invite?.expiresAt) ?? -Infinity) > now;
/** The first of these that is a valid time, else null. */
const firstTime = values => values.map(time).find(at => at !== null) ?? null;
/** When the event is: the request's day, else the booking's start. For sorting. */
const eventAt = item => firstTime([sourceOf(item).eventDate, item?.booking?.startAt, item?.booking?.eventDate]);
const DAY = 86_400_000;
/** The event is over: the booking's end (else start, else day) is past, as on the Bookings tab; else the end of the request's day. */
function eventOver(item, now) {
  const booking = item?.booking;
  const end = firstTime([booking?.endAt, booking?.startAt, booking?.eventDate]);
  if (end !== null) return end < now;
  const day = calendarDay(sourceOf(item).eventDate);
  return day !== null && day + DAY <= now;
}

/** Which segment a lead is in: "invites" until this partner quotes (or it is booked), then "quotes". */
export function leadSegment(item, now = Date.now()) { // `now` is taken like the other helpers; the segment does not depend on it.
  if (item?.booking) return 'quotes';
  // The invitations did not load: keep the lead where the partner looks for new requests (the screen says why).
  if (item?.inviteUnknown) return 'invites';
  const invite = item?.invite;
  if (!invite) return 'quotes';
  if (invite.status === 'QUOTED') return 'quotes';
  // Closed after the partner answered (a quote, interest or a question) and another vendor won: out of the way, under Quoted · Past.
  if (invite.status === 'CLOSED' && invite.respondedAt) return 'quotes';
  return 'invites';
}

const NEEDS_REPLY = ['INVITED', 'VIEWED', 'INTERESTED'];
const BOOKED = ['CONFIRMED', 'IN_PROGRESS', 'DISPUTED'];
/** Which group of its segment a lead is in: NEEDS (you), WAITING, BOOKED (Quoted only) or PAST. */
export function leadGroup(item, now = Date.now()) {
  const { invite, booking, request } = item ?? {};
  if (leadSegment(item, now) === 'invites') {
    if (item?.inviteUnknown) return requestDone(item) ? 'PAST' : 'WAITING';
    if (requestDone(item) || !inviteOpen(invite, now)) return 'PAST';
    if (NEEDS_REPLY.includes(invite?.status)) return 'NEEDS';
    if (invite?.status === 'CLARIFICATION_REQUESTED') return 'WAITING';
    return 'PAST';
  }
  if (booking) {
    if (needsAnswer(booking)) return 'NEEDS';
    if (['AWAITING_PAYMENT', 'REQUESTED', 'AWAITING_VENDOR'].includes(booking.status)) return 'WAITING';
    if (BOOKED.includes(booking.status)) return eventOver(item, now) ? 'PAST' : 'BOOKED';
    return 'PAST';
  }
  if (request?.status === 'CLOSED' || invite?.status === 'CLOSED') return 'PAST';
  // Nothing closes a request once its day goes by, so a quote for a day that has passed is over (as in the customer app), not waiting.
  const over = eventOver(item, now);
  if (wonWithoutBooking(item)) return over ? 'PAST' : 'BOOKED';
  return over ? 'PAST' : 'WAITING';
}
/** A legacy lead marked booked (CONVERTED) whose booking is not in the list, unless this partner's invitation was closed (another won). */
const wonWithoutBooking = item => !item?.booking && item?.request?.status === 'CONVERTED' && item?.invite?.status !== 'CLOSED';

/** Rows in a stable order by `key` (ascending, or descending with `direction` -1); rows without a key always go last. */
function ordered(rows, key, direction) {
  return rows.map((row, index) => ({ row, index, at: key(row) })).sort((a, b) => {
    if (a.at === null || b.at === null) return a.at === b.at ? a.index - b.index : a.at === null ? 1 : -1;
    return direction * (a.at - b.at) || a.index - b.index;
  }).map(entry => entry.row);
}
const createdAt = item => time(item?.invite?.createdAt) ?? time(item?.request?.createdAt) ?? time(item?.invite?.expiresAt);

/**
 * A segment's leads in its groups, in group order, leaving out empty groups. Invites: newest first in every group (as the customer's
 * Requests and the invitation list), so a request that just arrived is at the top; each card shows its own deadline. Quoted: what needs an
 * answer by the soonest deadline, what waits and what is booked by the soonest event, and past leads latest event first.
 */
export function leadGroups(items, segment, now = Date.now()) {
  const rows = (items ?? []).filter(item => item && leadSegment(item, now) === segment);
  return (LEAD_GROUPS[segment] ?? []).map(([key, label]) => {
    const inGroup = rows.filter(item => leadGroup(item, now) === key);
    const sorted = segment === 'invites' ? ordered(inGroup, createdAt, -1)
      : key === 'NEEDS' ? ordered(inGroup, item => time(item?.booking?.providerRespondBy), 1)
      : key === 'PAST' ? ordered(inGroup, eventAt, -1)
      : ordered(inGroup, eventAt, 1);
    return { key, label, rows: sorted };
  }).filter(section => section.rows.length);
}


const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A YYYY-MM-DD prefix as a calendar day (UTC midnight), so it never shifts across time zones; null without one. */
function calendarDay(value) {
  const m = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(at) || new Date(at).getUTCDate() !== Number(m[3]) ? null : at;
}
const YEAR_AFTER = 300 * DAY;
const dayLabel = (weekday, day, month, year, at, now) => `${weekday} ${day} ${month}${Math.abs(at - now) > YEAR_AFTER ? ` ${year}` : ''}`;
const validZone = zone => { try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone; } catch { return DEFAULT_TIME_ZONE; } };

/**
 * The card's date on the right: "Wed 30 Dec", with the year only when it is more than 300 days away ("Sun 24 Jan 2027"). The request's
 * event day as a calendar day, else the booking's start in the booking's own time zone. '' without a date.
 */
export function leadDay(item, now = Date.now()) {
  const day = calendarDay(sourceOf(item).eventDate);
  if (day !== null) {
    const d = new Date(day);
    return dayLabel(WEEKDAYS[d.getUTCDay()], d.getUTCDate(), MONTHS[d.getUTCMonth()], d.getUTCFullYear(), day, now);
  }
  const booking = item?.booking;
  const at = firstTime([booking?.startAt, booking?.eventDate]);
  if (at === null) return '';
  const parts = {};
  const zone = validZone(words(booking?.timeZone) || DEFAULT_TIME_ZONE);
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).formatToParts(new Date(at))) parts[part.type] = part.value;
  return dayLabel(parts.weekday, parts.day, parts.month, parts.year, at, now);
}

const GROUP_TONE = { NEEDS: 'warn', WAITING: 'brand', BOOKED: 'ok', PAST: 'neutral' };
const rupees = n => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Everything a lead's card shows, as the customer app's rows: the title (what and where; the customer's name is never sent), the date on
 * the right, "● status · fact" (fact: the budget or the agreed total), a small button for what needs the partner ("Reply", "Quote",
 * "Answer"), where a tap opens, and the priority boost (read out, not drawn).
 */
export function leadCard(item, now = Date.now()) {
  const source = sourceOf(item);
  const base = isFullEvent(source) ? inviteTitle(source) : leadTitle(source);
  const place = words(source.locality) || words(source.city);
  const title = place ? `${base} · ${place}` : base;
  const segment = leadSegment(item, now);
  const group = leadGroup(item, now);
  const { invite, booking } = item ?? {};
  const enquiry = { kind: 'enquiry', id: String(item?.id ?? '') };
  let status;
  let fact;
  let action = null;
  let open = enquiry;
  if (segment === 'invites') {
    fact = inviteBudget(source) || inviteGuests(source) || '';
    if (invite?.id) open = { kind: 'invite', id: invite.id };
    const left = timeLeft(invite?.expiresAt, now);
    const due = left.label.replace(/ left$/, '');
    if (item?.inviteUnknown) status = requestDone(item) ? ['Closed', 'neutral'] : ['Open', 'brand'];
    else if (group === 'NEEDS' && invite.status === 'INTERESTED') { status = [`Quote in ${due}`, left.tone]; action = { kind: 'quote', label: 'Quote' }; }
    else if (group === 'NEEDS') { status = [`Reply in ${due}`, left.tone]; action = { kind: 'reply', label: 'Reply' }; }
    // The partner can still answer until the deadline.
    else if (group === 'WAITING') status = ['Question sent', left.tone];
    else if (requestDone(item)) status = ['Closed', 'neutral'];
    else status = [inviteStatus(invite, now)[0], 'neutral'];
  } else if (booking) {
    // The agreed total only: the list carries no paid amount we can trust for every booking.
    const total = bookingTotal(booking);
    fact = total ? rupees(total) : '';
    // bookingStatus says "Needs your answer" first; only its awaiting-payment words are cut down for the card.
    status = booking.status === 'AWAITING_PAYMENT' ? ['Awaiting payment', 'brand'] : bookingStatus(booking);
    if (group === 'NEEDS') action = { kind: 'answer', label: 'Answer' };
    const id = bookingId(booking);
    if (id) open = { kind: 'booking', id };
  } else {
    // A booked lead still reads "Booked" once its day is over (under Past); any other past lead reads "Closed".
    status = wonWithoutBooking(item) ? ['Booked', 'ok'] : group === 'PAST' ? ['Closed', 'neutral'] : invite?.status === 'QUOTED' ? ['Quoted', 'brand'] : ['Open', 'brand'];
    // "Budget …", so the customer's budget is never read as the quote.
    const budget = inviteBudget(source).replace(/^Up to /, 'up to ').replace(/^From /, 'from ');
    fact = budget ? `Budget ${budget}` : inviteGuests(source) || '';
  }
  return { title, base, date: leadDay(item, now), status, fact, tone: GROUP_TONE[group], action, open, priority: invitePriority(invite) };
}

/** Does a lead match the search text? By what its card shows (what, where, status, budget or total), its city and the customer's need. */
export function leadItemMatches(item, query, now = Date.now()) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  const card = leadCard(item, now);
  const source = sourceOf(item);
  return [card.title, source.city, source.requirements, card.status[0], card.fact].some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}

/** A conversation's kind as a partner reads it. */
const CONVERSATION_KIND = {
  BOOKING_DIRECT: 'Booking', DIRECT: 'Customer', EVENT_COORDINATION: 'Event team', CUSTOMER_SUPPORT: 'Keystone support', CUSTOMER_ADMIN: 'Keystone support',
  SHARED_EVENT: 'Shared event', INQUIRY: 'Enquiry', DISPUTE: 'Dispute',
};
export function conversationKind(type) {
  return CONVERSATION_KIND[type] ?? String(type ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase());
}

/** When a conversation last moved: the time today, "Yesterday", or a short date. */
export function conversationTime(iso, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  return at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
