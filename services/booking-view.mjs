// Pure helpers for the partner booking screens. Kept free of React so they can be tested with node --test.

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';
const CLOSED = new Set(['CANCELLED', 'EXPIRED', 'COMPLETED']);

/** The backend sends both `id` and Mongo's `_id`; older rows may carry only one. */
export function bookingId(booking) {
  const value = booking?.id ?? booking?._id;
  return typeof value === 'string' && value ? value : null;
}

/** True while the customer waits on this partner to accept or decline. */
export function needsAnswer(booking) {
  return booking?.status === 'AWAITING_VENDOR' && (booking.providerStatus ?? 'PENDING') === 'PENDING';
}

/** [label, tone] from the partner's side of the booking. */
export function bookingStatus(booking) {
  if (needsAnswer(booking)) return ['Needs your answer', 'warn'];
  switch (booking?.status) {
    case 'REQUESTED': return ['Requested', 'neutral'];
    case 'AWAITING_VENDOR': return ['Waiting', 'neutral'];
    case 'AWAITING_PAYMENT': return ['Awaiting customer payment', 'brand'];
    case 'CONFIRMED': return ['Confirmed', 'ok'];
    case 'IN_PROGRESS': return ['In progress', 'ok'];
    case 'COMPLETED': return ['Completed', 'neutral'];
    case 'DISPUTED': return ['Disputed', 'bad'];
    case 'CANCELLED': return ['Cancelled', 'neutral'];
    case 'EXPIRED': return ['Expired', 'neutral'];
    default: return [booking?.status ? String(booking.status).replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) : 'Unknown', 'neutral'];
  }
}

const parts = (date, zone, options) => {
  const out = {};
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).formatToParts(date)) out[part.type] = part.value;
  return out;
};
const validDate = value => { if (!value) return null; const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; };
const zoneOf = booking => { const zone = booking?.timeZone || DEFAULT_TIME_ZONE; try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone; } catch { return DEFAULT_TIME_ZONE; } };

function dayText(date, zone) {
  const p = parts(date, zone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return `${p.weekday}, ${p.day} ${p.month} ${p.year}`;
}
function timeText(date, zone) {
  const p = parts(date, zone, { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

/** "Sun, 14 Feb 2027, 5:00 PM to 11:30 PM" in the booking's own zone, or null without a start. */
export function bookingWhen(booking) {
  const start = validDate(booking?.startAt ?? booking?.eventDate);
  if (!start) return null;
  const zone = zoneOf(booking);
  if (!booking?.startAt) return dayText(start, zone);
  const end = validDate(booking.endAt);
  if (!end) return `${dayText(start, zone)}, ${timeText(start, zone)}`;
  const sameDay = dayText(start, zone) === dayText(end, zone);
  return sameDay
    ? `${dayText(start, zone)}, ${timeText(start, zone)} to ${timeText(end, zone)}`
    : `${dayText(start, zone)}, ${timeText(start, zone)} to ${dayText(end, zone)}, ${timeText(end, zone)}`;
}

/** "14 Dec, 5:59 AM" for the accept-by deadline, or null. */
export function respondByText(booking) {
  const by = validDate(booking?.providerRespondBy);
  if (!by) return null;
  const zone = zoneOf(booking);
  const p = parts(by, zone, { day: 'numeric', month: 'short' });
  return `${p.day} ${p.month}, ${timeText(by, zone)}`;
}

const rupees = value => { if (value === null || value === undefined || value === '') return null; const n = Number(value); return Number.isFinite(n) ? n : null; };
const paise = value => { const n = rupees(value); return n === null ? null : n / 100; };

/** Agreed total in rupees: the agreed snapshot first, then the stored paise, then the legacy field. */
export function bookingTotal(booking) {
  return rupees(booking?.agreementSnapshot?.totalAmount) ?? paise(booking?.agreedTotalPaise) ?? rupees(booking?.agreedAmount);
}
/** Advance the customer has to pay, in rupees, or null when the backend sets none. */
export function bookingAdvance(booking) {
  const value = paise(booking?.advanceRequiredPaise);
  return value && value > 0 ? value : null;
}

/** Needs-your-answer first (soonest deadline), then upcoming by start, then closed or past, newest first. */
export function groupBookings(bookings, now = new Date()) {
  const rows = Array.isArray(bookings) ? bookings.filter(row => bookingId(row)) : [];
  const startOf = row => validDate(row.startAt ?? row.eventDate)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const answer = rows.filter(needsAnswer)
    .sort((a, b) => (validDate(a.providerRespondBy)?.getTime() ?? Infinity) - (validDate(b.providerRespondBy)?.getTime() ?? Infinity));
  const rest = rows.filter(row => !needsAnswer(row));
  const isPast = row => CLOSED.has(row.status) || (validDate(row.endAt ?? row.startAt ?? row.eventDate)?.getTime() ?? Infinity) < now.getTime();
  const upcoming = rest.filter(row => !isPast(row)).sort((a, b) => startOf(a) - startOf(b));
  const past = rest.filter(isPast).sort((a, b) => startOf(b) - startOf(a));
  return { answer, upcoming, past };
}

/** Plain words for the event-location endpoint's answer. */
export function eventLocationText(result) {
  if (!result) return null;
  if (result.shared && result.location) {
    const where = [result.location.venue, result.location.locality, result.location.city].filter(Boolean).join(', ');
    return where || 'The customer has not given a place yet.';
  }
  if (result.reason === 'NOT_ACCEPTED_YET') return 'The exact place is shared once you accept.';
  return 'The exact place is not shared for this booking.';
}

/** The filter chips on the Bookings tab: everything, then the three groups `groupBookings` makes. */
export const BOOKING_FILTERS = [['ALL', 'All'], ['answer', 'Needs your answer'], ['upcoming', 'Upcoming'], ['past', 'Past']];

/** What was booked: the first agreed item, or a plain fallback. */
export function bookingTitle(booking) {
  const title = booking?.agreementSnapshot?.items?.[0]?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : 'Booking request';
}

/** Who and where: "Customer · Location", from what the booking carries. */
export function bookingWho(booking) {
  return [booking?.customer?.name, booking?.location || booking?.city].filter(value => typeof value === 'string' && value.trim()).join(' · ');
}

/** Does a booking match the search text (what, who, where, reference or status)? */
export function bookingMatches(booking, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [bookingTitle(booking), booking?.customer?.name, booking?.location, booking?.city, booking?.reference, bookingStatus(booking)[0]]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}

/** The choice that lets the partner type a reason of their own. */
export const OTHER_REASON = 'OTHER';
const REASON_MIN = 3;
const COMMON_REASONS = [
  { value: 'BOOKED', label: 'Already booked on this date' },
  { value: 'TIME', label: 'Not available at this time' },
  { value: 'TOO_FAR', label: 'Too far from where we work' },
  { value: 'SHORT_NOTICE', label: 'Not enough time to prepare' },
  { value: 'CAPACITY', label: 'Not enough staff or equipment' },
];
const OTHER = { value: OTHER_REASON, label: 'Other', hint: 'Type your own reason' };
/** Why a partner turns a booking down, most common first. The label is what the customer reads, so each one makes sense on its own. */
export const DECLINE_REASONS = Object.freeze([...COMMON_REASONS, OTHER]);
/** The same for a lead invitation, where nothing is quoted yet, so the customer's budget can be the reason too. */
export const LEAD_DECLINE_REASONS = Object.freeze([...COMMON_REASONS, { value: 'BUDGET', label: 'The budget is too low for this work' }, OTHER]);

/** The reason to send, or null while there is nothing to send yet: nothing chosen, or Other with too little typed. */
export function declineReasonText(choice, typed, reasons = DECLINE_REASONS) {
  if (choice === OTHER_REASON) { const own = String(typed ?? '').trim(); return own.length >= REASON_MIN ? own : null; }
  return reasons.find(reason => reason.value === choice)?.label ?? null;
}
