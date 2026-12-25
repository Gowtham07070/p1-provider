import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  BUSINESS_TYPES, INDIAN_STATES, accountStatusView, initialForm, paymentAccountBody, paymentAccountProblems, stateForCity, tidyIfsc, tidyPan, tidyPhone,
} from '../services/payment-account.mjs';

const good = () => ({
  ...initialForm({ user: { fullName: 'Ravi Kumar', email: 'ravi@example.com', phone: '+91 98765 43210' }, profile: { businessName: 'Ravi’s Decor', city: 'Bengaluru' },
    address: '12, 3rd Cross, Domlur Layout', pincode: '560071' }),
  businessType: 'proprietorship', pan: 'ABCDE1234F', beneficiaryName: 'Ravi Kumar', accountNumber: '123456789012', accountNumberAgain: '123456789012',
  ifsc: 'HDFC0001234', termsAccepted: true,
});

test('the form starts with what Keystone already knows, so only the new details are typed', () => {
  const form = initialForm({ user: { fullName: 'Ravi Kumar', email: 'ravi@example.com', phone: '+91 98765 43210' }, profile: { businessName: 'Ravi’s Decor', city: 'Bengaluru' },
    address: '12, Domlur', pincode: '560071' });
  assert.deepEqual([form.contactName, form.email, form.phone, form.legalBusinessName, form.city, form.state, form.postalCode],
    ['Ravi Kumar', 'ravi@example.com', '9876543210', 'Ravi’s Decor', 'Bengaluru', 'Karnataka', '560071']);
  assert.deepEqual([form.pan, form.accountNumber, form.ifsc, form.termsAccepted], ['', '', '', false]);
  assert.equal(stateForCity('Nowhere'), '');
  assert.ok(INDIAN_STATES.includes('Karnataka') && INDIAN_STATES.length === 36);
  assert.equal(BUSINESS_TYPES.length, 10);
});

test('typing is tidied: PAN and IFSC in capitals, phone as ten digits', () => {
  assert.equal(tidyPan(' abcde-1234f '), 'ABCDE1234F');
  assert.equal(tidyIfsc('hdfc 0001234'), 'HDFC0001234');
  assert.equal(tidyPhone('091 98765 43210'), '9876543210');
  assert.equal(tidyPhone('98765'), '98765');
});

test('every field says what is wrong, and the form is ready only with agreement to the terms', () => {
  assert.deepEqual(paymentAccountProblems(good()), {});
  const problems = paymentAccountProblems({ ...good(), pan: 'ABCDE1234', ifsc: 'HDFC1001234', accountNumber: '12345', state: 'Narnia', phone: '1234567890', termsAccepted: false });
  assert.deepEqual(Object.keys(problems).sort(), ['accountNumber', 'ifsc', 'pan', 'phone', 'state', 'termsAccepted']);
  assert.match(paymentAccountProblems({ ...good(), accountNumberAgain: '123456789013' }).accountNumberAgain, /different/);
});

test('what is sent matches what Keystone accepts, with a long address split over two lines', () => {
  const body = paymentAccountBody({ ...good(), street1: 'x'.repeat(150) });
  assert.deepEqual(Object.keys(body).sort(), ['address', 'bank', 'businessType', 'contactName', 'email', 'legalBusinessName', 'pan', 'phone', 'termsAccepted']);
  assert.equal(body.address.street1.length, 100);
  assert.equal(body.address.street2.length, 50);
  assert.deepEqual(body.bank, { accountNumber: '123456789012', ifsc: 'HDFC0001234', beneficiaryName: 'Ravi Kumar' });
  assert.equal(body.termsAccepted, true);
  assert.equal('accountNumberAgain' in body, false);
});

test('each review state reads plainly, and the form shows only when the details can be sent', () => {
  assert.equal(accountStatusView({ status: 'NOT_STARTED' }).form, true);
  assert.equal(accountStatusView({ status: 'needs_clarification' }).form, true);
  for (const status of ['submitted', 'under_review', 'activated', 'rejected']) assert.equal(accountStatusView({ status }).form, false, status);
  assert.match(accountStatusView({ status: 'activated' }).title, /receive online payments/);
});

test('the screen keeps no PAN or bank details: not on the phone, and cleared once sent', async () => {
  const [screen, client, business] = await Promise.all(['app/(onboarding)/payments.tsx', 'services/payment-account-api.ts', 'app/(tabs)/profile.tsx']
    .map(path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')));
  assert.doesNotMatch(screen + client, /AsyncStorage|SecureStore/);
  assert.match(screen, /pan: '', accountNumber: '', accountNumberAgain: '', ifsc: ''/);
  assert.match(screen, /accessibilityRole="checkbox"/);
  assert.match(business, /'Get paid online'[^\n]*'\/\(onboarding\)\/payments'/);
});

test('test details fill a complete, valid form and keep what the partner already typed', async () => {
  const { initialForm, paymentAccountProblems, withTestDetails } = await import('../services/payment-account.mjs');
  const empty = withTestDetails(initialForm());
  assert.deepEqual(paymentAccountProblems(empty), {});
  const mine = withTestDetails(initialForm({ user: { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9123456780' }, profile: { businessName: 'Asha Decor', city: 'Chennai' } }));
  assert.deepEqual(paymentAccountProblems(mine), {});
  assert.equal(mine.legalBusinessName, 'Asha Decor'); assert.equal(mine.email, 'asha@example.com'); assert.equal(mine.phone, '9123456780');
  assert.equal(mine.state, 'Tamil Nadu'); assert.equal(mine.beneficiaryName, 'Asha Rao');
});

test('a send that stopped part-way says why, and keeps the form open to send again', () => {
  const view = problem => accountStatusView({ status: 'SETTING_UP', canSubmit: true, problem });
  assert.match(view('NOT_ENABLED').title, /Waiting on Razorpay/); assert.match(view('NOT_ENABLED').body, /Nothing is wrong with your details/);
  assert.match(view('DETAILS_REJECTED').body, /PAN and bank account/); assert.equal(view('DETAILS_REJECTED').tone, 'bad');
  assert.match(view('UNREACHABLE').title, /Couldn’t reach/);
  assert.match(view(null).title, /didn’t finish/);
  for (const problem of ['NOT_ENABLED', 'DETAILS_REJECTED', 'UNREACHABLE', null]) assert.equal(view(problem).form, true, String(problem));
});

test('the bank account last sent comes back as name, IFSC and last four digits; the number is typed again', () => {
  const form = initialForm({ bank: { beneficiaryName: 'Asha Rao', accountLast4: '7890', ifsc: 'hdfc0000317' } });
  assert.equal(form.beneficiaryName, 'Asha Rao'); assert.equal(form.ifsc, 'HDFC0000317');
  assert.equal(form.accountNumber, ''); assert.equal(form.accountNumberAgain, '');
});
