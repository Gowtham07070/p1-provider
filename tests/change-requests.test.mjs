import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { apiErrorFields } from '../services/api-error.mjs';
import {
  bankChangeBody, bankChangeProblems, bankConfirmText, businessNameBody, businessNameProblem, canCancelChange, changeListError, changeRequestErrorMessage, changeRequestNote,
  changeRequestTitle, changeStatusView, pendingBankRequest, reasonProblem, requestDate, tidyAccountNumber, tidyIfsc,
} from '../services/change-requests.mjs';
import { BANK_CHANGE_CHECKING, bankChangeAvailability } from '../services/payment-account.mjs';

// Partners are in India: dates are checked in IST, where a request made at 00:45 must not show the day before.
process.env.TZ = 'Asia/Kolkata';
/** A failed answer, as services/api.ts turns it into an error. */
const failed = (status, body = {}) => ({ status, ...apiErrorFields(status, { statusCode: status, details: [], ...body }, undefined, `Request failed with status code ${status}`) });
const request = (extra = {}) => ({
  id: 'cr-1', type: 'BANK_ACCOUNT', status: 'PENDING', newBusinessName: null, maskedBank: { maskedAccount: '••••9012', bankCode: 'HDFC', holderInitial: 'A***' },
  reason: null, requestedAt: '2026-03-14T19:15:00.000Z', decidedAt: null, decisionNote: null, applyFailure: null, applyFailureKind: null, applying: false, ...extra,
});

const goodBank = () => ({ beneficiaryName: 'Asha Rao', accountNumber: '123456789012', accountNumberAgain: '123456789012', ifsc: 'HDFC0001234', reason: '' });

test('a business name must be 2 to 120 characters (Keystone’s limit) and differ from the current one', () => {
  assert.equal(businessNameProblem('A', 'Lotus Events'), 'Enter a name between 2 and 120 characters.');
  assert.equal(businessNameProblem('x'.repeat(120), 'Lotus Events'), null);
  assert.equal(businessNameProblem('x'.repeat(121), 'Lotus Events'), 'Enter a name between 2 and 120 characters.');
  assert.equal(businessNameProblem('  Lotus Events  ', 'Lotus Events'), 'That is already your business name.');
  assert.equal(businessNameProblem('Lotus Studio', 'Lotus Events'), null);
});

test('the reason is optional and capped at 500 characters', () => {
  assert.equal(reasonProblem(''), null);
  assert.equal(reasonProblem('x'.repeat(500)), null);
  assert.match(reasonProblem('x'.repeat(501)), /500/);
});

test('the name request body leaves the reason out when it is empty', () => {
  assert.deepEqual(businessNameBody('  Lotus Studio ', '   '), { newBusinessName: 'Lotus Studio' });
  assert.deepEqual(businessNameBody('Lotus Studio', ' Renamed after rebrand '), { newBusinessName: 'Lotus Studio', reason: 'Renamed after rebrand' });
});

test('bank form: account number 9 to 18 digits, typed twice, IFSC in Keystone’s shape', () => {
  assert.deepEqual(bankChangeProblems(goodBank()), {});
  assert.ok(bankChangeProblems({ ...goodBank(), accountNumber: '12345678' }).accountNumber);
  assert.ok(bankChangeProblems({ ...goodBank(), accountNumber: '1234567890123456789' }).accountNumber);
  assert.equal(bankChangeProblems({ ...goodBank(), accountNumberAgain: '123456789013' }).accountNumberAgain, 'The account numbers do not match.');
  assert.ok(bankChangeProblems({ ...goodBank(), ifsc: 'HDFC1001234' }).ifsc);
  assert.ok(bankChangeProblems({ ...goodBank(), ifsc: 'hdfc0001234' }).ifsc);
  assert.ok(bankChangeProblems({ ...goodBank(), beneficiaryName: 'A' }).beneficiaryName);
});

test('the bank request body carries the typed details and no reason when it is empty', () => {
  assert.deepEqual(bankChangeBody(goodBank()), { accountNumber: '123456789012', ifsc: 'HDFC0001234', beneficiaryName: 'Asha Rao' });
  assert.deepEqual(bankChangeBody({ ...goodBank(), reason: 'New bank' }).reason, 'New bank');
});

test('typing helpers keep only digits in the account number and IFSC shape in the code', () => {
  assert.equal(tidyAccountNumber('12 34-56 789012345678901'), '123456789012345678');
  assert.equal(tidyIfsc('hdfc 0001234x'), 'HDFC0001234');
});

test('a request’s status reads in plain words with a matching tone', () => {
  assert.deepEqual(changeStatusView({ status: 'PENDING' }), { label: 'Waiting for our team', tone: 'warn' });
  assert.deepEqual(changeStatusView({ status: 'APPLIED' }), { label: 'Approved', tone: 'ok' });
  assert.deepEqual(changeStatusView({ status: 'REJECTED' }), { label: 'Not approved', tone: 'bad' });
  assert.deepEqual(changeStatusView({ status: 'CANCELLED' }), { label: 'Cancelled', tone: 'brand' });
});

test('a request names what was asked for, with the bank masked as Keystone returns it', () => {
  assert.equal(changeRequestTitle({ type: 'BUSINESS_NAME', newBusinessName: 'Lotus Studio', maskedBank: null }), 'Change name to Lotus Studio');
  assert.equal(changeRequestTitle({ type: 'BANK_ACCOUNT', newBusinessName: null, maskedBank: { maskedAccount: '••••9012', bankCode: 'HDFC', holderInitial: 'A***' } }),
    'Pay to ••••9012 · HDFC');
});

test('the team’s note shows for a rejection; a pending request says whether it is being applied, or why it was not', () => {
  assert.equal(changeRequestNote(request({ status: 'REJECTED', decisionNote: 'Name does not match the PAN' })), 'Not approved: Name does not match the PAN');
  assert.equal(changeRequestNote(request({ applyFailure: 'Razorpay timed out', applyFailureKind: 'RETRYABLE' })), 'Not applied yet, our team will retry.');
  // An older backend without the kind: still "will retry".
  assert.equal(changeRequestNote(request({ applyFailure: 'The payment provider did not apply the change.', applyFailureKind: undefined })), 'Not applied yet, our team will retry.');
  assert.match(changeRequestNote(request({ applyFailure: 'Razorpay did not accept the settlement bank', applyFailureKind: 'REJECTED' })), /Cancel this request and send corrected details/);
  assert.equal(changeRequestNote(request({ applying: true, applyFailureKind: 'RETRYABLE' })), 'Being applied now.');
  assert.equal(changeRequestNote(request()), null);
  assert.equal(changeRequestNote(request({ status: 'APPLIED', decisionNote: 'ok' })), null);
});

test('a pending request can be cancelled, except while it is being applied', () => {
  assert.equal(canCancelChange(request()), true);
  assert.equal(canCancelChange(request({ applying: true })), false);
  assert.equal(canCancelChange(request({ status: 'APPLIED' })), false);
});

test('request dates are the local day: 19:15Z is the next morning in IST', () => {
  assert.equal(requestDate('2026-03-14T19:15:00.000Z'), 'Sun 15 Mar');
  assert.equal(requestDate('2026-03-14T18:29:00.000Z'), 'Sat 14 Mar');
  assert.equal(requestDate('not a date'), null);
  assert.equal(requestDate(null), null);
});

test('the Requests list stays quiet on 404/403 and before anything was shown; a failed refresh offers a retry', () => {
  assert.equal(changeListError(failed(404, { message: 'Cannot GET /api/v1/provider/change-requests' }), true), null);
  assert.equal(changeListError(failed(403, { message: 'Provider profile required' }), true), null);
  assert.equal(changeListError(failed(500, { message: 'Internal server error' }), false), null);
  assert.equal(changeListError(new Error('Network Error'), false), null);
  assert.deepEqual(changeListError(failed(500, { message: 'Internal server error' }), true), { message: 'Your requests didn’t refresh.', retry: true });
});

test('a bank change already waiting is found in the list, so the form is not offered again', () => {
  const name = request({ id: 'cr-2', type: 'BUSINESS_NAME', maskedBank: null, newBusinessName: 'Lotus Studio' });
  assert.equal(pendingBankRequest([name, request({ status: 'CANCELLED' })]), null);
  assert.equal(pendingBankRequest([name, request()]).id, 'cr-1');
  assert.equal(pendingBankRequest(null), null);
});

test('the bank-change confirmation names the account it asks for', () => {
  assert.equal(bankConfirmText({ accountNumber: '123456789012', ifsc: 'HDFC0001234' }),
    'Payouts will move to the account ending 9012 (HDFC0001234) once our team approves it. Until then, they stay on your current account.');
});

test('the bank-change form shows only when Keystone says canRequestBankChange; while Razorpay checks, one line instead', () => {
  const bank = { beneficiaryName: 'Asha Rao', accountLast4: '9012', ifsc: 'HDFC0001234' };
  assert.equal(bankChangeAvailability({ status: 'activated', canRequestBankChange: true, bank: null }), 'form');
  // Activated before the bank field existed: no bank summary, but the change is allowed.
  assert.equal(bankChangeAvailability({ status: 'activated', canRequestBankChange: true }), 'form');
  // Razorpay is still checking: a saved bank is not enough.
  assert.equal(bankChangeAvailability({ status: 'under_review', canRequestBankChange: false, bank }), 'checking');
  assert.equal(bankChangeAvailability({ status: 'submitted', canRequestBankChange: false, bank }), 'checking');
  assert.equal(BANK_CHANGE_CHECKING, 'You can ask to change your bank once Razorpay has finished checking.');
  // An older backend without the flag, or an account that is not set up: nothing.
  assert.equal(bankChangeAvailability({ status: 'activated', bank }), 'hidden');
  assert.equal(bankChangeAvailability({ status: 'rejected', canRequestBankChange: false, bank }), 'hidden');
  assert.equal(bankChangeAvailability(null), 'hidden');
});

test('each refusal reason has its own words; other errors use Keystone’s message', () => {
  assert.match(changeRequestErrorMessage({ reason: 'NOT_VERIFIED', status: 409 }), /not locked yet/);
  assert.match(changeRequestErrorMessage({ reason: 'NO_CHANGE', status: 409 }), /already your business name/);
  assert.match(changeRequestErrorMessage({ reason: 'CHANGE_ALREADY_PENDING', status: 409 }), /waiting for a decision/);
  assert.match(changeRequestErrorMessage({ reason: 'PAYMENT_ACCOUNT_NOT_CREATED', status: 409 }), /payment account first/);
  assert.match(changeRequestErrorMessage({ reason: 'CHANGE_ENCRYPTION_NOT_CONFIGURED', status: 503 }), /aren’t available/);
  assert.equal(changeRequestErrorMessage(failed(409, { reason: 'PAYMENT_ACCOUNT_NOT_ACTIVE', message: 'You can ask to change your bank once Razorpay has finished checking your payment account.' })),
    'You can ask to change your bank once Razorpay has finished checking.');
  assert.match(changeRequestErrorMessage(failed(409, { reason: 'CHANGE_IN_PROGRESS', message: 'being applied right now' })), /being applied right now/);
  assert.equal(changeRequestErrorMessage(failed(429, { message: 'ThrottlerException: Too Many Requests' })), 'Too many attempts. Wait a few minutes and try again.');
  assert.equal(changeRequestErrorMessage({ status: 422, message: 'Bad input' }), 'Bad input.');
  assert.equal(changeRequestErrorMessage({ status: 500, message: 'boom' }), 'We couldn’t send your request. Check your connection and try again.');
  assert.equal(changeRequestErrorMessage(new Error('network')), 'We couldn’t send your request. Check your connection and try again.');
});

test('the request client, the profile check and the screens use the contract paths', async () => {
  const client = await readFile(new URL('../services/provider-change-requests.ts', import.meta.url), 'utf8');
  for (const path of ['/provider/change-requests\'', '/provider/change-requests/business-name', '/provider/change-requests/bank-account', '/cancel']) {
    assert.ok(client.includes(path), `client calls ${path}`);
  }
  const profile = await readFile(new URL('../services/provider-profile.ts', import.meta.url), 'utf8');
  assert.match(profile, /\/providers\/me\/profile/);
  const business = await readFile(new URL('../app/(onboarding)/business.tsx', import.meta.url), 'utf8');
  assert.match(business, /BUSINESS_NAME_LOCKED/);
  assert.match(business, /Request a name change/);
  assert.match(business, /withoutName\(allChanges\)/);
  const payments = await readFile(new URL('../app/(onboarding)/payments.tsx', import.meta.url), 'utf8');
  assert.match(payments, /BankChangeRequest/);
  assert.match(payments, /bankChange === 'form' \? <View/);
  assert.doesNotMatch(payments, /status\.bank \? <View style=\{\{ marginTop: 20 \}\}><BankChangeRequest/);
  const bankForm = await readFile(new URL('../components/BankChangeRequest.tsx', import.meta.url), 'utf8');
  assert.match(bankForm, /setForm\(current => \(\{ \.\.\.current, accountNumber: '', accountNumberAgain: '' \}\)\)/);
  assert.doesNotMatch(bankForm, /console\.|logger/);
  assert.match(bankForm, /pendingBankRequest\(rows\)/);
  assert.match(bankForm, /busyRef\.current = true;\n    const body/);
  const list = await readFile(new URL('../components/ChangeRequests.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(list, /shortDate|calendarDate/);
  const profileTab = await readFile(new URL('../app/(tabs)/profile.tsx', import.meta.url), 'utf8');
  assert.match(profileTab, /<ChangeRequests \/>/);
});
