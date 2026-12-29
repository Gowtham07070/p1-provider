// "Mark as done" for a partner's own booking: which state the booking page shows, in plain words. Kept free of React so it can be
// tested with node --test. Keystone keeps the completion as its own record beside the booking (keystone-backend
// src/services/settlements/booking-completion.service.ts); the booking itself stays CONFIRMED throughout.

import { DEFAULT_TIME_ZONE } from './booking-view.mjs';

/** The longest note for the customer Keystone accepts. */
export const COMPLETION_NOTE_MAX = 500;
export const COMPLETION_LOAD_FAILED = 'We couldn’t check whether this booking is marked done. Check your connection and try again.';
export const REPORT_FAILED = 'We couldn’t mark this booking done. Check your connection and try again.';
export const REJECTED_TITLE = 'Keystone did not accept your last report';
export const DISPUTED_TEXT = 'The customer says something went wrong. Keystone will contact you.';

const text = value => (typeof value === 'string' ? value.trim() : '');
const validDate = value => { if (!value) return null; const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; };
const zoneOf = booking => { const zone = booking?.timeZone || DEFAULT_TIME_ZONE; try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return zone; } catch { return DEFAULT_TIME_ZONE; } };
const parts = (date, zone, options) => {
  const out = {};
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).formatToParts(date)) out[part.type] = part.value;
  return out;
};

/** "Thu, 31 Dec, 9:00 AM" in the booking's own zone; the year is added only when it is not this year. Null without a valid time. */
export function momentText(value, booking, now = new Date()) {
  const date = validDate(value);
  if (!date) return null;
  const zone = zoneOf(booking);
  const p = parts(date, zone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const thisYear = parts(now, zone, { year: 'numeric' }).year;
  return `${p.weekday}, ${p.day} ${p.month}${p.year === thisYear ? '' : ` ${p.year}`}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

/** A booking made from this partner's own quote. A booking that is part of an event's single agreement is marked done through the event. */
export function isStandaloneBooking(booking) {
  return booking?.sourceAgreementType === 'PROVIDER_QUOTATION' && !booking?.masterPaymentReferenceId;
}

/** Whether the booking page has anything to say about marking it done: a standalone booking that is confirmed, with this partner's yes. */
export function completionApplies(booking) {
  return isStandaloneBooking(booking) && booking.status === 'CONFIRMED' && booking.providerStatus === 'ACCEPTED';
}

/** The customer's name when the booking carries one, for "Waiting for Asha to confirm". */
function customerName(booking) {
  return text(booking?.customer?.name) || text(booking?.customerName) || null;
}

/**
 * What the booking page shows about marking the booking done, or null when it shows nothing (an event booking, one that is not confirmed,
 * or a report in a state this app does not know yet).
 *
 * `completion` is the report Keystone holds: null when there is none, undefined while it is still being read. `loadError` is the line to
 * show when reading it failed. `now` decides whether the booking has started.
 *
 * The answer: `kind` (notStarted, checking, loadFailed, ready, rejected, waiting, completed, disputed), `quiet` (plain small text rather than
 * a coloured box), `tone` and `icon` for the box, `title` and `body`, `note` (the partner's note, as a line to show) and `action` with
 * `actionLabel`: 'report' for the Mark as done button, 'retry' to read the report again, or null for no button.
 */
export function completionPanel(booking, completion, now = new Date(), loadError = '') {
  if (!completionApplies(booking)) return null;
  const start = validDate(booking.startAt);
  // Without a start time Keystone is the judge: the button shows and a refusal is explained.
  const started = !start || now.getTime() >= start.getTime();
  const notStarted = title => ({ kind: 'notStarted', quiet: true, tone: 'brand', icon: 'clock', title,
    body: `You can mark this booking done once it starts (${momentText(start, booking, now)}).`, note: null, action: null, actionLabel: null });

  if (completion === undefined) {
    // Nothing can be reported before the start, so the wait is shown before the report has been read, and even when reading it failed.
    if (!started) return notStarted(null);
    if (text(loadError)) return { kind: 'loadFailed', quiet: false, tone: 'bad', icon: 'alert', title: null, body: text(loadError), note: null, action: 'retry', actionLabel: 'Try again' };
    return { kind: 'checking', quiet: true, tone: 'brand', icon: 'info', title: null, body: 'Checking whether this booking is marked done…', note: null, action: null, actionLabel: null };
  }

  const status = completion?.status ?? null;
  if (status === null || status === 'REJECTED') {
    const rejected = status === 'REJECTED';
    if (!started) return notStarted(rejected ? REJECTED_TITLE : null);
    return rejected
      ? { kind: 'rejected', quiet: false, tone: 'warn', icon: 'alert', title: REJECTED_TITLE, body: 'If the work is done, you can mark this booking done again.', note: null, action: 'report', actionLabel: 'Mark as done' }
      : { kind: 'ready', quiet: false, tone: 'brand', icon: 'check', title: 'Finished the work?', body: 'Mark this booking done once you have delivered the service. The customer is then asked to confirm it happened.', note: null, action: 'report', actionLabel: 'Mark as done' };
  }

  const who = customerName(booking);
  if (status === 'REPORTED') {
    const reported = momentText(completion.reportedAt, booking, now);
    const note = text(completion.reportNote);
    return { kind: 'waiting', quiet: false, tone: 'brand', icon: 'clock', title: `Waiting for ${who ?? 'the customer'} to confirm`,
      body: reported ? `You marked it done on ${reported}.` : 'You marked it done.', note: note ? `Your note: “${note}”` : null, action: null, actionLabel: null };
  }
  if (status === 'CONFIRMED_BY_CUSTOMER' || status === 'VERIFIED_BY_ADMIN') {
    const by = status === 'VERIFIED_BY_ADMIN' ? 'Keystone' : who ?? 'The customer';
    const when = momentText(completion.verifiedAt, booking, now);
    return { kind: 'completed', quiet: false, tone: 'ok', icon: 'checks', title: 'Completed', body: when ? `${by} confirmed it on ${when}.` : `${by} confirmed it.`, note: null, action: null, actionLabel: null };
  }
  if (status === 'DISPUTED') return { kind: 'disputed', quiet: false, tone: 'warn', icon: 'alert', title: null, body: DISPUTED_TEXT, note: null, action: null, actionLabel: null };
  return null;
}

/** Milliseconds until the booking starts, when that is within a day, so an open page can offer the button then; otherwise null. */
export function completionWaitMs(booking, now = new Date()) {
  if (!completionApplies(booking)) return null;
  const start = validDate(booking.startAt);
  if (!start) return null;
  const wait = start.getTime() - now.getTime();
  return wait > 0 && wait <= 24 * 60 * 60 * 1000 ? wait + 1000 : null;
}

/** The body to send: the note trimmed and kept within Keystone's limit, or nothing when it is empty. */
export function completionReportBody(note) {
  const value = text(note).slice(0, COMPLETION_NOTE_MAX).trim();
  return value ? { note: value } : {};
}

/** Reading the report answers 404 when there is none yet: that is "no report", not a failure. */
export function isNoCompletion(error) {
  return Number(error?.status) === 404;
}

const REFUSALS = Object.freeze({
  SERVICE_NOT_STARTED: 'This booking hasn’t started yet. You can mark it done once it starts.',
  BOOKING_NOT_CONFIRMED: 'Only confirmed bookings can be marked done.',
  COMPLETION_FROM_EVENT_RECORDS: 'This booking is part of an event, so it is marked done through the event instead.',
});

/**
 * The words for a failed Mark as done, and whether trying again could help. Keystone's reason is matched first; otherwise its own message
 * is used for a request it turned down, and a generic line for anything else (no connection, a server fault).
 */
export function completionErrorMessage(error) {
  const reason = error?.reason;
  if (reason && REFUSALS[reason]) return { message: REFUSALS[reason], retry: false };
  const status = Number(error?.status);
  if (status === 404) return { message: 'This booking is no longer available.', retry: false };
  if (status === 403) return { message: 'You do not have access to this booking.', retry: false };
  const message = text(error?.message);
  if (message && status >= 400 && status < 500 && status !== 401) return { message: /[.!?…]$/.test(message) ? message : `${message}.`, retry: true };
  return { message: REPORT_FAILED, retry: true };
}
