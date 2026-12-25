import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { gateStep } = await import('../ui/loadGate.ts');
const D = 200, M = 500;

test('a quick load never shows a skeleton', () => {
  // Loading starts: show nothing, and plan the skeleton for 200 ms later.
  assert.deepEqual(gateStep(true, 'waiting', null, 0, D, M), { phase: 'waiting', after: { ms: 200, phase: 'skeleton' } });
  // Data arrives at 120 ms, before the skeleton was due: straight to the content.
  assert.deepEqual(gateStep(false, 'waiting', null, 120, D, M), { phase: 'content' });
});

test('a shown skeleton stays at least half a second, then the content takes over', () => {
  // The skeleton appeared at 200 ms; data arrives at 300 ms: hold it another 400 ms.
  assert.deepEqual(gateStep(false, 'skeleton', 200, 300, D, M), { phase: 'skeleton', after: { ms: 400, phase: 'content' } });
  // Data arrives after the minimum: no extra wait.
  assert.deepEqual(gateStep(false, 'skeleton', 200, 900, D, M), { phase: 'content' });
  // Still loading with the skeleton up: nothing changes.
  assert.deepEqual(gateStep(true, 'skeleton', 200, 5000, D, M), { phase: 'skeleton' });
});

test('loading again from content starts over with the same delay', () => {
  assert.deepEqual(gateStep(true, 'content', null, 0, D, M), { phase: 'waiting', after: { ms: 200, phase: 'skeleton' } });
});

test('every screen with an inline skeleton goes through the gate', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const path of ['app/(tabs)/dashboard.tsx', 'app/(tabs)/enquiries.tsx', 'app/(tabs)/bookings.tsx', 'app/(tabs)/messages.tsx', 'app/notifications.tsx', 'app/(onboarding)/index.tsx'])
    assert.match(await read(path), /<Loadable loading=\{/, `${path} shows its skeleton without the gate`);
  assert.match(await read('app/bookings/[bookingId].tsx'), /const phase = useLoadGate\(!data && !error\);/);
  // The full-screen skeleton waits too, then fades the placeholders in.
  assert.match(await read('ui/SkeletonScreen.tsx'), /const phase = useLoadGate\(true\);[\s\S]*phase !== 'skeleton' \? null/);
});

test('the setup checklist loads as its own shape: real step names, shimmering status parts, no lone grey bar', async () => {
  const screen = await readFile(new URL('../app/(onboarding)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /<Loadable loading=\{loading\} skeleton=\{<SetupSkeleton titles=\{steps\.map\(step => step\.title\)\} \/>\}>/);
  assert.doesNotMatch(screen, /skeleton=\{<Skeleton height=\{64\} radius=\{14\} \/>\}/);
  assert.match(screen, /<Skeleton width=\{36\} height=\{36\} radius=\{18\} \/>/);
});
