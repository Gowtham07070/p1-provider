import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = async (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('task collection paginates every event and removes assignment N+1 calls', async () => {
  const code = await source('app/tasks.tsx');
  assert.match(code, /totalPages/);
  assert.match(code, /eventCache\.tasks/);
  assert.match(code, /i ?\+= ?5/);
  assert.doesNotMatch(code, /eventApi\.assignments/);
  assert.match(code, /AbortController/);
  // A long list renders in steps: a FlatList, or a capped list with "Show more".
  assert.match(code, /FlatList|rows\.slice\(0, shown\)/);
});

test('operations cache is session isolated, expiring, and invalidatable', async () => {
  const code = await source('services/event-cache.ts');
  assert.match(code, /owner!==userId/);
  assert.match(code, /TTL=30_000/);
  assert.match(code, /invalidateEvent/);
  assert.match(code, /clear\(\)/);
  const auth = await source('providers/AuthProvider.tsx');
  assert.match(auth, /eventCache\.clear\(\)/);
});

test('event workspace reuses the authorized event projection', async () => {
  const code = await source('app/events/[eventId].tsx');
  assert.match(code, /e\.assignments \|\| \[\]/);
  assert.match(code, /e\.services \|\| \[\]/);
  assert.match(code, /e\.timeline \|\| \[\]/);
  assert.doesNotMatch(code, /eventApi\.(assignments|services|timeline)/);
});

test('schedule is read-only and derives upcoming items from backend event dates', async () => {
  const code = await source('app/schedule.tsx');
  assert.match(code, /event\.eventDate/);
  assert.match(code, /eventCache\.events/);
  assert.match(code, /FlatList/);
  assert.doesNotMatch(code, /calendar|reminder|notification/i);
  assert.doesNotMatch(code, /eventApi\.(create|update|delete)/);
});

test('task writes remain confirmed and single-flight with cache invalidation', async () => {
  const detail = await source('app/events/[eventId]/tasks/[taskId].tsx');
  assert.match(detail, /Alert\.alert/);
  assert.match(detail, /createSingleFlight/);
  assert.match(detail, /allowedTaskTransitions/);
  assert.match(detail, /eventCache\.invalidateEvent/);
  const coordination = await source('app/events/[eventId]/coordination.tsx');
  assert.match(coordination, /dueAt/);
  assert.match(coordination, /createSingleFlight/);
});
