import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const {
  parseYears, businessDetailsProblems, businessDetailsValid, businessDetailsChanges, businessDetailsComplete, businessDocumentMissing, hasBusinessDocument, needsBusinessDocument,
} = await import('../services/business-details.mjs');

test('years of experience is a whole number from 0 to 100', () => {
  assert.deepEqual(parseYears(''), { ok: true, years: null });
  assert.deepEqual(parseYears(' 7 '), { ok: true, years: 7 });
  assert.deepEqual(parseYears('0'), { ok: true, years: 0 });
  assert.equal(parseYears('101').ok, false);
  assert.equal(parseYears('7.5').ok, false);
  assert.equal(parseYears('seven').ok, false);
});

test('each field says what is wrong, and the form is valid only when nothing is', () => {
  assert.deepEqual(businessDetailsProblems({ name: 'The Bloom Studio', about: 'Flowers', years: '0' }), { name: null, about: null, years: null });
  // What you do and years of experience are required.
  assert.match(businessDetailsProblems({ name: 'Bloom', about: '  ', years: '7' }).about, /what you do/);
  assert.match(businessDetailsProblems({ name: 'Bloom', about: 'Flowers', years: '' }).years, /Enter your years of experience/);
  assert.equal(businessDetailsValid({ name: 'Bloom', about: '', years: '7' }), false);
  assert.equal(businessDetailsValid({ name: 'Bloom', about: 'Flowers', years: '' }), false);
  assert.match(businessDetailsProblems({ name: '  ', about: '', years: '' }).name, /Enter your business name/);
  assert.match(businessDetailsProblems({ name: 'A', about: '', years: '' }).name, /at least 2/);
  assert.match(businessDetailsProblems({ name: 'Bloom', about: 'x'.repeat(401), years: '' }).about, /under 400/);
  assert.match(businessDetailsProblems({ name: 'Bloom', about: '', years: '200' }).years, /up to 100/);
  assert.equal(businessDetailsValid({ name: 'Bloom', about: 'Flowers', years: '7' }), true);
  assert.equal(businessDetailsValid({ name: 'Bloom', about: 'Flowers', years: '7x' }), false);
});

test('saving sends only what changed, so untouched fields are never overwritten', () => {
  const saved = { name: 'Test Events Co', about: null, years: null };
  assert.deepEqual(businessDetailsChanges(saved, { name: 'Test Events Co', about: '', years: '' }), {});
  assert.deepEqual(businessDetailsChanges(saved, { name: ' Bloom Studio ', about: ' Flowers ', years: '7' }), { businessName: 'Bloom Studio', description: 'Flowers', yearsInBusiness: 7 });
  assert.deepEqual(businessDetailsChanges({ name: 'Bloom', about: 'Flowers', years: 7 }, { name: 'Bloom', about: 'Flowers', years: '7' }), {});
  // A backend that does not report the description: an empty box keeps what was saved there.
  assert.deepEqual(businessDetailsChanges({ name: 'Bloom', about: undefined, years: undefined }, { name: 'Bloom', about: '', years: '' }), {});
  assert.deepEqual(businessDetailsChanges({ name: 'Bloom', about: 'Old', years: 3 }, { name: 'Bloom', about: '', years: '' }), { description: '' });
});

test('the screen has years of experience, saves only changes and returns to the setup checklist', async () => {
  const screen = await readFile(new URL('../app/(onboarding)/business.tsx', import.meta.url), 'utf8');
  assert.match(screen, /label="Years of experience"[^\n]*keyboardType="number-pad"/);
  assert.doesNotMatch(screen, /\boptional\b/);
  assert.match(screen, /if \(documentMissing\) \{ router\.replace\(uploadHref\); return; \}/);
  assert.match(screen, /providerProfile\.save\(providerId, changes\)/);
  assert.match(screen, /disabled=\{!providerId \|\| saving \|\| !changed \|\| !valid\}/);
  assert.doesNotMatch(screen, /Continue to dashboard/);
  assert.match(screen, /goBack\(\);\n/);
});

test('more than 3 years of experience needs a business document that was not turned down', () => {
  assert.deepEqual([null, 0, 3, 4, 20].map(needsBusinessDocument), [false, false, false, true, true]);
  const sent = (documentType, status = 'PENDING') => [{ documentType, status }];
  assert.equal(hasBusinessDocument(sent('BUSINESS_REGISTRATION')), true);
  assert.equal(hasBusinessDocument(sent('GST_CERTIFICATE', 'VERIFIED')), true);
  assert.equal(hasBusinessDocument(sent('GST_CERTIFICATE', 'REJECTED')), false);
  assert.equal(hasBusinessDocument(sent('OTHER')), false);
  assert.equal(businessDocumentMissing(4, []), true);
  assert.equal(businessDocumentMissing(4, sent('OTHER')), true);
  assert.equal(businessDocumentMissing(4, sent('GST_CERTIFICATE')), false);
  assert.equal(businessDocumentMissing(3, []), false);
  // Documents that could not be read are not called missing.
  assert.equal(businessDocumentMissing(4, null), false);
});

test('the details step is done only with name, what you do and years', () => {
  assert.equal(businessDetailsComplete({ businessName: 'Bloom', description: 'Flowers', yearsInBusiness: 0 }), true);
  assert.equal(businessDetailsComplete({ businessName: 'Bloom', description: null, yearsInBusiness: 4 }), false);
  assert.equal(businessDetailsComplete({ businessName: 'Bloom', description: 'Flowers', yearsInBusiness: null }), false);
  assert.equal(businessDetailsComplete(null), false);
});
