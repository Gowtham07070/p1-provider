import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('a lead opens in the v2 layout: back to Leads, status tag, event, customer, need and quotes, next step at the bottom', async () => {
  const screen = await read('app/enquiries/[inquiryId].tsx');
  assert.match(screen, /from '@\/ui'/);
  assert.doesNotMatch(screen, /components\/commerce\/CommerceUI|ScreenHeader|SafeAreaView/);
  assert.match(screen, /kind: 'back', backLabel: 'Leads', title: leadTitle\(inquiry\)/);
  assert.match(screen, /right: <Tag label=\{statusLabel\} tone=\{statusTone\} \/>/);
  for (const heading of ['The event', 'Customer', 'What they need']) assert.ok(screen.includes(`title="${heading}"`), heading);
  assert.match(screen, /Your quotes \(\$\{sorted\.length\}\)/);
  // The next step: carry on with a draft, else create a quote; nothing once booked or closed.
  assert.match(screen, /const footer = !canQuote \? undefined : draft \?/);
  assert.match(screen, /Continue your draft quote/);
  assert.match(screen, /pathname: '\/quotations\/create', params: \{ inquiryId: inquiry\.id \}/);
  // Tap to call or email the customer.
  assert.match(screen, /Linking\.openURL\(`tel:/);
  assert.match(screen, /Linking\.openURL\(`mailto:/);
  assert.match(screen, /<RefreshControl refreshing=\{refreshing\} onRefresh=\{refresh\}/);
});
