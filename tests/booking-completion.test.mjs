import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { apiErrorFields } from '../services/api-error.mjs';
import {
  COMPLETION_LOAD_FAILED, COMPLETION_NOTE_MAX, DISPUTED_TEXT, REJECTED_TITLE, REPORT_FAILED, completionApplies, completionErrorMessage, completionPanel,
  completionReportBody, completionWaitMs, isNoCompletion, isStandaloneBooking, momentText,
} from '../services/booking-completion.mjs';

// A standalone booking that starts Thu 31 Dec 2026 at 9:00 AM in India.
const booking = { id: 'b1', status: 'CONFIRMED', providerStatus: 'ACCEPTED', sourceAgreementType: 'PROVIDER_QUOTATION', masterPaymentReferenceId: null,
  startAt: '2026-12-31T03:30:00.000Z', endAt: '2026-12-31T12:30:00.000Z', timeZone: 'Asia/Kolkata' };
const before = new Date('2026-12-28T10:00:00.000Z');
const after = new Date('2026-12-31T17:00:00.000Z');
const report = (extra = {}) => ({ bookingId: 'b1', status: 'REPORTED', verified: false, reportedAt: '2026-12-31T16:45:00.000Z', reportNote: null, verifiedAt: null, version: 1, ...extra });
/** A failed answer, as services/api.ts turns it into an error. */
const failed = (status, body = {}) => ({ status, ...apiErrorFields(status, { statusCode: status, details: [], ...body }, undefined, `Request failed with status code ${status}`) });

test('only a standalone booking that is confirmed and accepted can be marked done here', () => {
  assert.equal(isStandaloneBooking(booking), true);
  assert.equal(completionApplies(booking), true);
  // Part of an event's single agreement: marked done through the event, so the page shows nothing new.
  assert.equal(completionApplies({ ...booking, sourceAgreementType: 'MASTER_QUOTATION' }), false);
  assert.equal(completionApplies({ ...booking, masterPaymentReferenceId: 'ref-1' }), false);
  assert.equal(completionApplies({ ...booking, sourceAgreementType: undefined }), false);
  for (const status of ['AWAITING_VENDOR', 'AWAITING_PAYMENT', 'CANCELLED', 'EXPIRED']) assert.equal(completionApplies({ ...booking, status }), false);
  assert.equal(completionApplies({ ...booking, providerStatus: 'PENDING' }), false);
  for (const row of [{ ...booking, sourceAgreementType: 'MASTER_QUOTATION' }, { ...booking, status: 'AWAITING_PAYMENT' }, null]) {
    assert.equal(completionPanel(row, null, after), null);
    assert.equal(completionWaitMs(row, before), null);
  }
});

test('times read like the rest of the booking page, in the booking’s zone, with the year only when it is not this year', () => {
  assert.equal(momentText(booking.startAt, booking, before), 'Thu, 31 Dec, 9:00 AM');
  assert.equal(momentText('2027-01-02T03:30:00.000Z', booking, before), 'Sat, 2 Jan 2027, 9:00 AM');
  // No zone on the booking: India.
  assert.equal(momentText(booking.startAt, { ...booking, timeZone: null }, before), 'Thu, 31 Dec, 9:00 AM');
  assert.equal(momentText('not a date', booking, before), null);
  assert.equal(momentText(null, booking, before), null);
});

test('before the booking starts there is only a quiet note and no button, even while the report is still being read', () => {
  for (const completion of [null, undefined]) {
    const panel = completionPanel(booking, completion, before);
    assert.equal(panel.kind, 'notStarted');
    assert.equal(panel.quiet, true);
    assert.equal(panel.body, 'You can mark this booking done once it starts (Thu, 31 Dec, 9:00 AM).');
    assert.equal(panel.action, null);
  }
  // A failed read before the start still shows only the quiet note: there can be no report yet.
  const failedEarly = completionPanel(booking, undefined, before, COMPLETION_LOAD_FAILED);
  assert.deepEqual([failedEarly.kind, failedEarly.quiet, failedEarly.action], ['notStarted', true, null]);
});

test('once it has started, a booking with no report offers Mark as done', () => {
  const panel = completionPanel(booking, null, after);
  assert.equal(panel.kind, 'ready');
  assert.equal(panel.action, 'report');
  assert.equal(panel.actionLabel, 'Mark as done');
  assert.equal(panel.quiet, false);
  // Right at the start counts as started, as Keystone counts it.
  assert.equal(completionPanel(booking, null, new Date(booking.startAt)).action, 'report');
  // No start time on the booking: Keystone decides, so the button shows.
  assert.equal(completionPanel({ ...booking, startAt: null }, null, before).action, 'report');
});

test('while the report is read there is no button; a failed read says so and offers Try again', () => {
  const checking = completionPanel(booking, undefined, after);
  assert.equal(checking.kind, 'checking');
  assert.equal(checking.action, null);
  const failedRead = completionPanel(booking, undefined, after, COMPLETION_LOAD_FAILED);
  assert.equal(failedRead.kind, 'loadFailed');
  assert.equal(failedRead.body, COMPLETION_LOAD_FAILED);
  assert.deepEqual([failedRead.action, failedRead.actionLabel], ['retry', 'Try again']);
  // A report already on screen stays while a later read fails.
  assert.equal(completionPanel(booking, report(), after, COMPLETION_LOAD_FAILED).kind, 'waiting');
});

test('a report Keystone did not accept can be sent again, and says why the button is back', () => {
  const panel = completionPanel(booking, report({ status: 'REJECTED' }), after);
  assert.equal(panel.kind, 'rejected');
  assert.equal(panel.tone, 'warn');
  assert.equal(panel.title, REJECTED_TITLE);
  assert.equal(panel.action, 'report');
  const early = completionPanel(booking, report({ status: 'REJECTED' }), before);
  assert.deepEqual([early.kind, early.title, early.action], ['notStarted', REJECTED_TITLE, null]);
});

test('a sent report waits for the customer, by name when the booking has one, with the date and the note', () => {
  const panel = completionPanel({ ...booking, customer: { name: ' Asha Rao ' } }, report({ reportNote: '  Thank you for having us!  ' }), after);
  assert.equal(panel.kind, 'waiting');
  assert.equal(panel.title, 'Waiting for Asha Rao to confirm');
  assert.equal(panel.body, 'You marked it done on Thu, 31 Dec, 10:15 PM.');
  assert.equal(panel.note, 'Your note: “Thank you for having us!”');
  assert.equal(panel.action, null);
  const plain = completionPanel(booking, report({ reportNote: '   ' }), after);
  assert.equal(plain.title, 'Waiting for the customer to confirm');
  assert.equal(plain.note, null);
  assert.equal(completionPanel(booking, report({ reportedAt: null }), after).body, 'You marked it done.');
});

test('a confirmed report shows Completed, with who confirmed it and when', () => {
  const byCustomer = completionPanel(booking, report({ status: 'CONFIRMED_BY_CUSTOMER', verified: true, verifiedAt: '2027-01-01T05:00:00.000Z' }), after);
  assert.deepEqual([byCustomer.kind, byCustomer.tone, byCustomer.title, byCustomer.action], ['completed', 'ok', 'Completed', null]);
  assert.equal(byCustomer.body, 'The customer confirmed it on Fri, 1 Jan 2027, 10:30 AM.');
  const named = completionPanel({ ...booking, customer: { name: 'Asha Rao' } }, report({ status: 'CONFIRMED_BY_CUSTOMER', verifiedAt: '2026-12-31T17:30:00.000Z' }), after);
  assert.equal(named.body, 'Asha Rao confirmed it on Thu, 31 Dec, 11:00 PM.');
  const byKeystone = completionPanel(booking, report({ status: 'VERIFIED_BY_ADMIN', verified: true, verifiedAt: '2026-12-31T17:30:00.000Z' }), after);
  assert.equal(byKeystone.body, 'Keystone confirmed it on Thu, 31 Dec, 11:00 PM.');
  assert.equal(completionPanel(booking, report({ status: 'VERIFIED_BY_ADMIN', verifiedAt: null }), after).body, 'Keystone confirmed it.');
});

test('a disputed report warns that Keystone will be in touch; an unknown state shows nothing', () => {
  const panel = completionPanel(booking, report({ status: 'DISPUTED' }), after);
  assert.deepEqual([panel.kind, panel.tone, panel.body, panel.action], ['disputed', 'warn', DISPUTED_TEXT, null]);
  assert.equal(completionPanel(booking, report({ status: 'SOMETHING_NEW' }), after), null);
});

test('nothing on screen names a status code or a state as Keystone spells it', () => {
  const states = [null, report(), report({ status: 'REJECTED' }), report({ status: 'CONFIRMED_BY_CUSTOMER', verifiedAt: after.toISOString() }),
    report({ status: 'VERIFIED_BY_ADMIN', verifiedAt: after.toISOString() }), report({ status: 'DISPUTED' })];
  for (const completion of states) {
    const panel = completionPanel(booking, completion, after);
    assert.doesNotMatch([panel.title, panel.body, panel.note].filter(Boolean).join(' '), /[A-Z]{2,}_|\b\d{3}\b/);
  }
});

test('a refused Mark as done is explained in plain words, and only worth trying again when the refusal may pass', () => {
  assert.deepEqual(completionErrorMessage(failed(409, { reason: 'SERVICE_NOT_STARTED', message: 'The service has not started yet.' })),
    { message: 'This booking hasn’t started yet. You can mark it done once it starts.', retry: false });
  assert.deepEqual(completionErrorMessage(failed(409, { reason: 'BOOKING_NOT_CONFIRMED', message: 'x' })), { message: 'Only confirmed bookings can be marked done.', retry: false });
  assert.deepEqual(completionErrorMessage(failed(409, { reason: 'COMPLETION_FROM_EVENT_RECORDS', message: 'x' })),
    { message: 'This booking is part of an event, so it is marked done through the event instead.', retry: false });
  assert.deepEqual(completionErrorMessage(failed(404, { message: 'Booking not found' })), { message: 'This booking is no longer available.', retry: false });
  // Anything else: Keystone's own words for a request it turned down, a plain line for the rest, and Try again.
  assert.deepEqual(completionErrorMessage(failed(409, { message: 'The completion changed concurrently; try again' })), { message: 'The completion changed concurrently; try again.', retry: true });
  assert.deepEqual(completionErrorMessage(failed(500, { message: 'Internal server error' })), { message: REPORT_FAILED, retry: true });
  assert.deepEqual(completionErrorMessage({ status: 0, message: 'Unable to reach Keystone. Check your internet connection and try again.' }), { message: REPORT_FAILED, retry: true });
  assert.deepEqual(completionErrorMessage(new Error('boom')), { message: REPORT_FAILED, retry: true });
});

test('the note is optional, trimmed and kept within Keystone’s 500 characters', () => {
  assert.equal(COMPLETION_NOTE_MAX, 500);
  assert.deepEqual(completionReportBody('   '), {});
  assert.deepEqual(completionReportBody(undefined), {});
  assert.deepEqual(completionReportBody('  All done, thank you!  '), { note: 'All done, thank you!' });
  assert.equal(completionReportBody('x'.repeat(600)).note.length, 500);
});

test('no report yet is a 404, not a failure', () => {
  assert.equal(isNoCompletion(failed(404, { message: 'Completion report not found' })), true);
  assert.equal(isNoCompletion(failed(500)), false);
  assert.equal(isNoCompletion(null), false);
});

test('an open page offers the button when the booking starts, if that is within a day', () => {
  assert.equal(completionWaitMs(booking, new Date('2026-12-31T03:00:00.000Z')), 30 * 60 * 1000 + 1000);
  assert.equal(completionWaitMs(booking, before), null);
  assert.equal(completionWaitMs(booking, after), null);
  assert.equal(completionWaitMs({ ...booking, startAt: null }, before), null);
});

test('the booking page reads the report each time it shows, and sends Mark as done once, after asking', async () => {
  const [page, client] = await Promise.all(['../app/bookings/[bookingId].tsx', '../services/client.ts'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  // Read inside the focus effect (which also runs on pull to refresh) and again when the app comes back to the front.
  const focus = page.slice(page.indexOf('useFocusEffect(useCallback'), page.indexOf('}, [bookingId, user?.id, reload]));'));
  assert.match(focus, /if \(!completionApplies\(row\)\) return;/);
  assert.match(focus, /bookings\.completion\(bookingId, \{ signal: controller\.signal \}\)/);
  assert.match(focus, /if \(isNoCompletion\(cause\)\) \{ setCompletion\(null\);/);
  assert.match(focus, /AppState\.addEventListener\('change'/);
  // One send at a time: a ref guards it and the button is busy meanwhile.
  assert.match(page, /if \(!bookingId \|\| reportingNow\.current\) return;/);
  assert.match(page, /busy=\{reporting\} disabled=\{reporting \|\| busy\}/);
  // Asking first: a sheet with an optional note, capped at Keystone's limit, sent only after the sheet has gone.
  assert.match(page, /<BottomSheet title="Mark as done"[^>]*avoidKeyboard>/);
  assert.match(page, /<Field label="Note for the customer" optional [^>]*maxLength=\{COMPLETION_NOTE_MAX\}/);
  assert.match(page, /dismiss\(onSend\)/);
  assert.match(client, /completion: \(id:string,config\?:RequestConfig\) => api\.get<BookingCompletion>\(`\/bookings\/\$\{seg\(id\)\}\/completion`/);
  // Only a type comes from the completion helpers, so the client still loads with nothing but ./api.
  assert.match(client, /^import type \{ BookingCompletion \} from '\.\/booking-completion\.mjs';$/m);
  assert.match(client, /reportCompletion: \(id:string,body:\{note\?:string\}\) => api\.post<BookingCompletion>\(`\/bookings\/\$\{seg\(id\)\}\/completion`,body\)/);
});
