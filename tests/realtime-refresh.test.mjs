import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('live updates never put a screen into a reload loop', async () => {
  const hook = await read('realtime/use-event-realtime.ts');
  // The subscription's own confirmation is not a change: the first reconcile per event is skipped.
  assert.match(hook, /onReconcile: \(\) => \{ if \(confirmed\.has\(eventId\)\) refresh\(\); else confirmed\.add\(eventId\); \}/);
  // Many changes at once are one reload.
  assert.match(hook, /if \(!active \|\| timers\.size\) return;/);
  // A screen with nothing to watch must not close the connection other screens share.
  assert.match(hook, /if \(!userId \|\| !key\) return;/);
  assert.doesNotMatch(hook, /disconnectEventRealtime/);
  // Reloading keeps the screen's data, so its watched events (and the subscription) stay put.
  const detail = await read('app/assignments/[assignmentId].tsx');
  assert.doesNotMatch(detail, /setBusy\(true\); setError\(''\); setAssignment\(null\)/);
  for (const path of ['app/events/[eventId]/tasks/[taskId].tsx', 'app/events/[eventId]/coordination.tsx'])
    assert.doesNotMatch(await read(path), /setBusy\(true\); setEvent\(null\)/, path);
});
