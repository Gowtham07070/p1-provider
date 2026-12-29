import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  DEFAULT_PAYMENT_PLAN, PAYMENT_PLANS, balanceDueAt, paymentPolicy, planAdvancePaise, planFromPolicy, planSummary, quotePayload, quoteProblem, quoteTotalPaise, validUntilIn,
} from '../services/quote-form.mjs';
import { quotePlanRows } from '../services/quote-view.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const now = new Date('2026-12-26T10:00:00.000Z');
const base = { mode: 'items', items: [{ title: 'Full wedding planning', quantity: 1, unitPrice: '75000' }], total: '', validUntil: validUntilIn(15, now),
  tax: '', discount: '', hasPdf: false, eventDate: '2027-01-20T00:00:00.000Z' };

test('every quote carries a structured plan: by default 30% when the customer books, the balance 7 days before the event', () => {
  assert.equal(DEFAULT_PAYMENT_PLAN, '30');
  assert.deepEqual(PAYMENT_PLANS.map(([value]) => value), ['30', '50', 'full', 'custom']);
  assert.deepEqual(paymentPolicy(base, now), { version: 1, advanceAmountPaise: 2_250_000, balanceDueAt: '2027-01-13T00:00:00.000Z' });
  assert.deepEqual(quotePayload({ ...base, paymentPlan: '30' }).paymentPolicy?.advanceAmountPaise, 2_250_000);
});

test('the total is worked out the way Keystone does it: items, tax and discount, or the PDF total', () => {
  assert.equal(quoteTotalPaise({ ...base, items: [{ title: 'Decor', quantity: 2, unitPrice: '1000.50' }, { title: '', quantity: 1, unitPrice: '' }], tax: '180', discount: '100' }), 208_100);
  assert.equal(quoteTotalPaise({ ...base, mode: 'pdf', total: '45,000.5', tax: '1800' }), 4_500_050);
});

test('50%, the whole amount, or an amount of the partner\'s own', () => {
  assert.equal(planAdvancePaise('50', 7_500_000), 3_750_000);
  assert.equal(planAdvancePaise('full', 7_500_000), 7_500_000);
  assert.equal(planAdvancePaise('custom', 7_500_000, '10000'), 1_000_000);
  assert.equal(planAdvancePaise('30', 208_100), 62_400, '30% to the whole rupee, as the backend default does');
  // Paying everything up front leaves no balance, so no due date.
  assert.deepEqual(paymentPolicy({ ...base, paymentPlan: 'full' }, now), { version: 1, advanceAmountPaise: 7_500_000 });
});

test('without an event date, or with the event less than 7 days away, the balance has no fixed date', () => {
  assert.equal(balanceDueAt(null, now), null);
  assert.equal(balanceDueAt('2026-12-30T00:00:00.000Z', now), null);
  assert.equal(balanceDueAt('nonsense', now), null);
  assert.deepEqual(paymentPolicy({ ...base, eventDate: null }, now), { version: 1, advanceAmountPaise: 2_250_000 });
});

test('what the form shows: the advance, the balance and the day it is due', () => {
  assert.deepEqual(planSummary(base, now), { advance: 22_500, balance: 52_500, dueDay: '2027-01-13' });
  assert.equal(planSummary({ ...base, items: [] }, now), null, 'nothing to show before there is a total');
});

test('an amount of the partner\'s own must be entered and no more than the total', () => {
  assert.equal(quoteProblem({ ...base, paymentPlan: 'custom', customAdvance: '' }, now), 'Enter the advance the customer pays when booking.');
  assert.equal(quoteProblem({ ...base, paymentPlan: 'custom', customAdvance: '80000' }, now), 'The advance can’t be more than the total.');
  assert.equal(quoteProblem({ ...base, paymentPlan: 'custom', customAdvance: '20000' }, now), '');
  assert.equal(paymentPolicy({ ...base, paymentPlan: 'custom', customAdvance: '80000' }, now), null);
  assert.ok(!('paymentPolicy' in quotePayload({ ...base, items: [] })), 'no plan is sent without a total');
});

test('revising a quote starts from the plan it had', () => {
  assert.deepEqual(planFromPolicy({ advanceAmountPaise: 2_250_000 }, 7_500_000), { paymentPlan: '30', customAdvance: '' });
  assert.deepEqual(planFromPolicy({ advanceAmountPaise: 3_750_000 }, 7_500_000), { paymentPlan: '50', customAdvance: '' });
  assert.deepEqual(planFromPolicy({ advanceAmountPaise: 7_500_000 }, 7_500_000), { paymentPlan: 'full', customAdvance: '' });
  assert.deepEqual(planFromPolicy({ advanceAmountPaise: 1_000_050 }, 7_500_000), { paymentPlan: 'custom', customAdvance: '10000.50' });
  assert.deepEqual(planFromPolicy(null, 7_500_000), { paymentPlan: '30', customAdvance: '' });
});

test('the quote form offers the plans, sends the plan with the quote, and no longer suggests free-text plans that contradict it', async () => {
  const source = await read('app/quotations/create.tsx');
  assert.match(source, /How the customer pays/);
  assert.match(source, /PAYMENT_PLANS\.map/);
  assert.match(source, /paymentPlan, customAdvance, eventDate: inquiry\?\.eventDate/);
  assert.match(source, /planFromPolicy\(quote\.paymentPolicy/);
  assert.doesNotMatch(source, /PAYMENT_SHORTCUTS/);
});

test('a sent quote shows the partner the plan it sent', async () => {
  const policy = { totalPaise: 7_500_000, advanceAmountPaise: 2_250_000, milestones: [
    { key: 'BOOKING_ADVANCE', dueAt: null }, { key: 'REMAINING_BALANCE', dueAt: '2027-01-13T00:00:00.000Z' }] };
  const [first, second] = quotePlanRows(policy);
  assert.deepEqual(first, { label: 'When the customer books', amount: 22_500 });
  assert.equal(second.amount, 52_500);
  assert.match(second.label, /^By .*13.*Jan.*2027$/);
  assert.equal(quotePlanRows({ ...policy, milestones: [{ key: 'REMAINING_BALANCE', dueAt: null }] })[1].label, 'The rest, before the event');
  assert.equal(quotePlanRows(null), null);
  assert.match(await read('app/quotations/[quotationId].tsx'), /quotePlanRows\(data\.paymentPolicy\)/);
});
