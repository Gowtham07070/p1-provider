import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  CUSTOM_SERVICE_NAME, customNameProblem, dropdownCategories, isOtherCategory, serviceLabel, serviceRequest, tidyServiceName,
} from '../services/service-choice.mjs';

const catering = { id: 'c-1', name: 'Catering', slug: 'catering' };
const venues = { id: 'c-2', name: 'Venues', slug: 'venues' };
const other = { id: 'c-9', name: 'Other', slug: 'other' };

test('the dropdown lists categories by name with Other last, whatever order the server sends', () => {
  assert.deepEqual(dropdownCategories([other, venues, catering]).map(c => c.name), ['Catering', 'Venues', 'Other']);
  assert.deepEqual(dropdownCategories([venues, catering]).map(c => c.name), ['Catering', 'Venues']);
  assert.deepEqual(dropdownCategories([]), []);
});

test('Other is recognised by its slug only', () => {
  assert.equal(isOtherCategory(other), true);
  assert.equal(isOtherCategory({ id: 'x', name: 'Other', slug: 'OTHER' }), true);
  assert.equal(isOtherCategory({ id: 'x', name: 'Other things' }), false);
  assert.equal(isOtherCategory(undefined), false);
});

test('a service named under Other is tidied and checked like the server does', () => {
  assert.equal(tidyServiceName('  Balloon   decor '), 'Balloon decor');
  assert.match(customNameProblem(''), /at least 2/);
  assert.match(customNameProblem('  a  '), /at least 2/);
  assert.match(customNameProblem('x'.repeat(CUSTOM_SERVICE_NAME.max + 1)), /80 characters or fewer/);
  assert.equal(customNameProblem('Balloon decor'), null);
});

test('the save request sends the custom name only with Other', () => {
  assert.deepEqual(serviceRequest({ category: other, customName: ' Balloon  decor ', basePrice: ' 15000 ', description: ' Kids parties ' }),
    { categoryId: 'c-9', customName: 'Balloon decor', basePrice: '15000', description: 'Kids parties' });
  assert.deepEqual(serviceRequest({ category: catering, customName: 'Ignored', basePrice: '', description: '  ' }), { categoryId: 'c-1' });
  assert.equal(serviceRequest({ category: other, customName: ' ' }), null);
  assert.equal(serviceRequest({ category: null }), null);
});

test('a saved service is named by the partner\'s own name under Other, otherwise by its category', () => {
  assert.equal(serviceLabel({ customName: 'Balloon decor' }, other), 'Balloon decor');
  assert.equal(serviceLabel({ customName: null }, catering), 'Catering');
  assert.equal(serviceLabel({}, undefined), 'Service');
});

test('the services screen uses the dropdown with an Other name field, not a long list of options', async () => {
  const screen = await readFile(new URL('../app/(onboarding)/services.tsx', import.meta.url), 'utf8');
  assert.match(screen, /<MultiSelectField\b/);
  assert.match(screen, /label="Your service"/);
  assert.match(screen, /serviceRequest\(/);
  assert.doesNotMatch(screen, /accessibilityRole="radio"/);
  assert.match(screen, /No service categories are available yet/);
  assert.match(screen, /setAttempt\(/);
});
