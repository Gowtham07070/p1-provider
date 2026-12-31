import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { eventServices, inviteTitle, isFullEvent } from '../services/lead-invitation-view.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const snapshot = { groupRole: 'MANAGER', eventType: null, bundle: [
  { categoryId: 'd', title: 'Stage & Floral Decor', budgetMin: 20000, budgetMax: 40000, notes: 'Marigold at the entrance' },
  { categoryId: 'c', title: 'Catering', budgetMin: null, budgetMax: 60000, notes: null },
] };

test('a whole-event lead lists every service with its budget and notes, and says so in its title', () => {
  assert.equal(isFullEvent(snapshot), true);
  assert.deepEqual(eventServices(snapshot), [
    { title: 'Stage & Floral Decor', budget: '₹20,000 – ₹40,000', notes: 'Marigold at the entrance' },
    { title: 'Catering', budget: 'Up to ₹60,000', notes: '' },
  ]);
  assert.equal(inviteTitle(snapshot), 'Whole event · 2 services');
  // A single-service request from a group, or any other lead, is not a whole event.
  assert.equal(isFullEvent({ groupRole: 'SERVICE', eventType: 'WEDDING' }), false);
  assert.equal(inviteTitle({ eventType: 'WEDDING' }), 'Wedding');
});

test('the lead shows the whole event and quoting starts with one line per service', async () => {
  const [lead, create] = await Promise.all([read('app/leads/[id].tsx'), read('app/quotations/create.tsx')]);
  assert.match(lead, /The whole event · \$\{services\.length === 1 \? '1 service' : `\$\{services\.length\} services`\}/);
  assert.match(lead, /label=\{services\.length \? 'Quote for everything' : 'Create quotation'\}/);
  // Items first, unless the partner chose in the chat to upload their own PDF (`opening` is only ever set from a chat).
  assert.match(create, /if \(!quote && nextInquiry\.groupRole === 'MANAGER' && nextInquiry\.bundle\?\.length\) \{\s*setMode\(opening \?\? 'items'\);/);
});
