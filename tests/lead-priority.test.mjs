import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { invitePriority } from '../services/lead-invitation-view.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a request the customer boosted reads "Priority · ₹1,000"; none without a boost', () => {
  assert.equal(invitePriority({ boostPaise: 100_000 }), 'Priority · ₹1,000');
  assert.equal(invitePriority({ boostPaise: 300_000 }), 'Priority · ₹3,000');
  for (const none of [{}, { boostPaise: null }, { boostPaise: 0 }, null, undefined]) assert.equal(invitePriority(none), '');
});

test('the invitations list and the invitation show the Priority mark, and say who the boost is paid to: the first vendor booked and paid for the event', async () => {
  const [list, lead, types] = await Promise.all([read('app/leads/index.tsx'), read('app/leads/[id].tsx'), read('services/types.ts')]);
  assert.match(types, /boostPaise\?:number\|null/);
  assert.match(list, /\{priority \? <Tag icon="star" label=\{priority\} tone="warn" \/> : null\}/);
  assert.match(list, /accessibilityLabel=\{\[priority, title, label/);
  assert.match(lead, /The customer added a priority boost to hear back sooner\. It is paid on top of the quote to the first vendor they book and pay for this event\./);
  // Never promised to every vendor invited: only the first booking paid for the event carries it.
  assert.doesNotMatch(lead + list, /paid to you|you will (get|receive)/i);
});
