import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DECLINE_REASONS, LEAD_DECLINE_REASONS, OTHER_REASON, declineReasonText, bookingAdvance, bookingId, bookingStatus, bookingTotal, bookingWhen, eventLocationText, groupBookings, needsAnswer, respondByText } from '../services/booking-view.mjs';

const base = { id: 'b1', status: 'AWAITING_VENDOR', providerStatus: 'PENDING', startAt: '2027-02-14T11:30:00.000Z', endAt: '2027-02-14T18:00:00.000Z', timeZone: 'Asia/Kolkata' };

test('booking id falls back to the Mongo _id', () => {
  assert.equal(bookingId({ _id: 'x' }), 'x');
  assert.equal(bookingId({ id: 'y', _id: 'x' }), 'y');
  assert.equal(bookingId({}), null);
});

test('only a pending request waiting on this partner needs an answer', () => {
  assert.equal(needsAnswer(base), true);
  assert.equal(needsAnswer({ ...base, providerStatus: 'ACCEPTED' }), false);
  assert.equal(needsAnswer({ ...base, status: 'AWAITING_PAYMENT' }), false);
  assert.deepEqual(bookingStatus(base), ['Needs your answer', 'warn']);
  assert.deepEqual(bookingStatus({ status: 'AWAITING_PAYMENT', providerStatus: 'ACCEPTED' }), ['Awaiting customer payment', 'brand']);
  assert.deepEqual(bookingStatus({ status: 'CONFIRMED' }), ['Confirmed', 'ok']);
  assert.deepEqual(bookingStatus({ status: 'SOMETHING_NEW' }), ['Something new', 'neutral']);
});

test('times show in the booking zone, not the phone zone', () => {
  assert.equal(bookingWhen(base), 'Sun, 14 Feb 2027, 5:00 PM to 11:30 PM');
  assert.equal(bookingWhen({ ...base, endAt: '2027-02-14T20:00:00.000Z' }), 'Sun, 14 Feb 2027, 5:00 PM to Mon, 15 Feb 2027, 1:30 AM');
  assert.equal(bookingWhen({ ...base, timeZone: 'Not/AZone' }), 'Sun, 14 Feb 2027, 5:00 PM to 11:30 PM');
  assert.equal(bookingWhen({ eventDate: '2027-03-02T00:00:00.000Z' }), 'Tue, 2 Mar 2027');
  assert.equal(bookingWhen({}), null);
  assert.equal(respondByText({ ...base, providerRespondBy: '2026-12-14T00:29:00.000Z' }), '14 Dec, 5:59 AM');
});

test('amounts come from the agreed snapshot, then paise, then the old field', () => {
  assert.equal(bookingTotal({ agreementSnapshot: { totalAmount: '60000.00' }, agreedTotalPaise: 1 }), 60000);
  assert.equal(bookingTotal({ agreedTotalPaise: 3000000 }), 30000);
  assert.equal(bookingTotal({ agreedAmount: '1200.50' }), 1200.5);
  assert.equal(bookingTotal({}), null);
  assert.equal(bookingAdvance({ advanceRequiredPaise: 1800000 }), 18000);
  assert.equal(bookingAdvance({ advanceRequiredPaise: 0 }), null);
});

test('bookings group into needs answer, upcoming and past', () => {
  const now = new Date('2026-12-13T00:00:00Z');
  const rows = [
    { ...base, id: 'late', providerRespondBy: '2026-12-15T00:00:00Z' },
    { ...base, id: 'soon', providerRespondBy: '2026-12-14T00:00:00Z' },
    { id: 'march', status: 'AWAITING_PAYMENT', providerStatus: 'ACCEPTED', startAt: '2027-03-02T05:00:00Z' },
    { id: 'feb', status: 'CONFIRMED', startAt: '2027-02-20T04:30:00Z' },
    { id: 'gone', status: 'CANCELLED', startAt: '2027-07-02T05:00:00Z' },
    { id: 'old', status: 'CONFIRMED', startAt: '2026-11-01T05:00:00Z', endAt: '2026-11-01T10:00:00Z' },
    { status: 'CONFIRMED' },
  ];
  const groups = groupBookings(rows, now);
  assert.deepEqual(groups.answer.map(r => r.id), ['soon', 'late']);
  assert.deepEqual(groups.upcoming.map(r => r.id), ['feb', 'march']);
  assert.deepEqual(groups.past.map(r => r.id), ['gone', 'old']);
  assert.deepEqual(groupBookings(null), { answer: [], upcoming: [], past: [] });
});

test('event location is described in plain words', () => {
  assert.equal(eventLocationText({ shared: true, location: { venue: 'Taj West End', locality: null, city: 'Bengaluru' } }), 'Taj West End, Bengaluru');
  assert.equal(eventLocationText({ shared: false, reason: 'NOT_ACCEPTED_YET' }), 'The exact place is shared once you accept.');
  assert.equal(eventLocationText({ shared: false, reason: 'OTHER' }), 'The exact place is not shared for this booking.');
  assert.equal(eventLocationText(null), null);
});

test('declining offers five reasons and Other, and sends the customer plain words', () => {
  assert.equal(DECLINE_REASONS.length, 6);
  assert.equal(DECLINE_REASONS.at(-1).value, OTHER_REASON);
  assert.equal(new Set(DECLINE_REASONS.map(reason => reason.value)).size, 6);
  assert.equal(declineReasonText('BOOKED', ''), 'Already booked on this date');
  // Text typed under Other before changing their mind is not sent.
  assert.equal(declineReasonText('TOO_FAR', 'half typed'), 'Too far from where we work');
  assert.equal(declineReasonText(OTHER_REASON, '  Our decorator is on leave  '), 'Our decorator is on leave');
  // Nothing to send yet: nothing chosen, Other left empty or too short, an unknown choice.
  for (const [choice, typed] of [['', ''], [OTHER_REASON, ''], [OTHER_REASON, ' ab '], ['NOPE', 'text']]) assert.equal(declineReasonText(choice, typed), null);
});

test('the booking page chooses the reason from the dropdown and shows the typing box only for Other', async () => {
  const [page, picker] = await Promise.all(['../app/bookings/[bookingId].tsx', '../components/DeclineReason.tsx'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  assert.match(page, /<DeclineReason choice=\{reasonChoice\}/);
  assert.match(page, /variant="danger"[^\n]*disabled=\{busy \|\| !declineReason\}/);
  assert.match(page, /scrollRef=\{page\}/);
  assert.match(picker, /reasons = DECLINE_REASONS/);
  assert.match(picker, /\{other \? <Field/);
});

test('a lead has the same reasons, and the budget: nothing has been quoted yet', () => {
  assert.deepEqual(LEAD_DECLINE_REASONS.filter(reason => reason.value !== 'BUDGET'), DECLINE_REASONS);
  assert.equal(LEAD_DECLINE_REASONS.at(-1).value, OTHER_REASON);
  assert.equal(declineReasonText('BUDGET', '', LEAD_DECLINE_REASONS), 'The budget is too low for this work');
  assert.equal(declineReasonText('BUDGET', ''), null);
  assert.equal(declineReasonText(OTHER_REASON, 'On leave', LEAD_DECLINE_REASONS), 'On leave');
});
