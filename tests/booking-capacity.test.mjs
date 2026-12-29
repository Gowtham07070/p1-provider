import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  BUFFER_CHOICES, MAX_CAPACITY, bufferLabel, capacityDraft, capacityLabel, capacityRequests, clampCapacity, offeredServices, serviceNames, unconfirmedServices,
} from '../services/capacity-view.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const decor = { categoryId: 'cat-decor', name: 'Decor' };
const catering = { categoryId: 'cat-catering', name: 'Catering' };
const policy = (categoryId, capacity, extra = {}) => ({ categoryId, capacity, setupBufferMinutes: 0, teardownBufferMinutes: 0, confirmed: true, ...extra });

test('the services offered come from the profile, once each, named as customers see them', () => {
  const profile = { services: [
    { categoryId: 'cat-decor', category: { id: 'cat-decor', name: 'Decor' } },
    { categoryId: 'cat-decor', category: { id: 'cat-decor', name: 'Decor' } },
    { category: { id: 'cat-other', name: 'Other' }, customName: 'Fire dancers' },
    { categoryId: '', category: null },
  ] };
  assert.deepEqual(offeredServices(profile), [decor, { categoryId: 'cat-other', name: 'Fire dancers' }]);
  assert.deepEqual(offeredServices(null), []);
});

test('a service customers cannot book yet is one without a confirmed setting', () => {
  assert.deepEqual(unconfirmedServices([decor, catering], [policy('cat-decor', 2)]), [catering]);
  assert.deepEqual(unconfirmedServices([decor], [policy('cat-decor', 2, { confirmed: false })]), [decor]);
  assert.deepEqual(unconfirmedServices([decor, catering], [policy('cat-decor', 1), policy('cat-catering', 3)]), []);
  assert.equal(serviceNames([decor, catering, { categoryId: 'x', name: 'Music' }]), 'Decor, Catering and Music');
  assert.equal(serviceNames([decor]), 'Decor');
});

test('the form starts from what is saved, 1 at a time for a service with nothing saved', () => {
  assert.deepEqual(capacityDraft([decor, catering], [policy('cat-decor', 4, { setupBufferMinutes: 60, teardownBufferMinutes: 120 })]),
    { capacities: { 'cat-decor': 4, 'cat-catering': 1 }, setupBufferMinutes: 60, teardownBufferMinutes: 120 });
  assert.deepEqual(capacityDraft([decor], []), { capacities: { 'cat-decor': 1 }, setupBufferMinutes: 0, teardownBufferMinutes: 0 });
});

test('saving sends one setting per service, with the same time before and after for all', () => {
  const draft = { capacities: { 'cat-decor': 3, 'cat-catering': 99 }, setupBufferMinutes: 60, teardownBufferMinutes: 0 };
  assert.deepEqual(capacityRequests([decor, catering], draft), [
    { categoryId: 'cat-decor', capacity: 3, setupBufferMinutes: 60, teardownBufferMinutes: 0 },
    { categoryId: 'cat-catering', capacity: MAX_CAPACITY, setupBufferMinutes: 60, teardownBufferMinutes: 0 },
  ]);
});

test('capacity is a whole number from 1 to 20; labels read naturally', () => {
  assert.equal(MAX_CAPACITY, 20);
  assert.deepEqual([clampCapacity(0), clampCapacity(2.4), clampCapacity(50), clampCapacity('x')], [1, 2, 20, 1]);
  assert.equal(capacityLabel(1), '1 booking at a time');
  assert.equal(capacityLabel(3), '3 bookings at the same time');
  assert.deepEqual(BUFFER_CHOICES.map(([minutes]) => minutes), [0, 60, 120, 240]);
  assert.equal(bufferLabel(120), '2 hours');
  assert.equal(bufferLabel(90), '90 minutes');
});

test('the setting has its own screen, reached from Business, and Today asks verified partners who have not set it', async () => {
  const [layout, profile, dashboard, screen, client] = await Promise.all([read('app/_layout.tsx'), read('app/(tabs)/profile.tsx'),
    read('app/(tabs)/dashboard.tsx'), read('app/capacity.tsx'), read('services/booking-capacity.ts')]);
  assert.match(layout, /const PRIVATE_ROUTES=\[.*'capacity'.*\];/);
  assert.match(profile, /'Bookings at the same time'[^\n]*'\/capacity'/);
  assert.match(dashboard, /business\?\.live !== true/);
  assert.match(dashboard, /settings\.canConfigure \? unconfirmedServices\(services, settings\.policies\) : null/);
  assert.match(dashboard, /router\.push\('\/capacity'\)/);
  assert.match(screen, /capacityRequests\(loaded\.services, draft\)/);
  assert.match(screen, /disabled=\{saving \|\| locked\}/);
  assert.match(client, /api\.get<CapacitySettings>\('\/bookings\/provider\/availability'/);
  assert.match(client, /api\.put<[^>]+>\('\/bookings\/provider\/availability', body\)/);
});
