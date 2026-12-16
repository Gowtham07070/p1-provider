import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { parseYears, businessDetailsProblems, businessDetailsValid, businessDetailsChanges } = await import('../services/business-details.mjs');

test('years in business is optional, a whole number from 0 to 100', () => {
  assert.deepEqual(parseYears(''), { ok: true, years: null });
  assert.deepEqual(parseYears(' 7 '), { ok: true, years: 7 });
  assert.deepEqual(parseYears('0'), { ok: true, years: 0 });
  assert.equal(parseYears('101').ok, false);
  assert.equal(parseYears('7.5').ok, false);
  assert.equal(parseYears('seven').ok, false);
});

test('each field says what is wrong, and the form is valid only when nothing is', () => {
  assert.deepEqual(businessDetailsProblems({ name: 'The Bloom Studio', about: '', years: '' }), { name: null, about: null, years: null });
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

test('the screen has years in business, saves only changes and returns to the setup checklist', async () => {
  const screen = await readFile(new URL('../app/(onboarding)/business.tsx', import.meta.url), 'utf8');
  assert.match(screen, /label="Years in business"[^\n]*keyboardType="number-pad"/);
  assert.match(screen, /providerProfile\.save\(providerId, changes\)/);
  assert.match(screen, /disabled=\{!providerId \|\| saving \|\| !changed \|\| !valid\}/);
  assert.doesNotMatch(screen, /Continue to dashboard/);
  assert.match(screen, /goBack\(\);\n/);
});
