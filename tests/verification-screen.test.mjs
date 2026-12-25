import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Verification and visibility is built like the other setup screens', async () => {
  const screen = await read('app/(onboarding)/verification.tsx');
  // The shared back bar, grouped rows and one footer action, not the older card-and-button layout.
  assert.match(screen, /<Screen\s+header=\{\{kind:'back',backLabel:'Back',title:'Verification and visibility'/);
  assert.match(screen, /footer=\{error\?undefined:<Button label="Upload a document" icon="upload" onPress=\{upload\}\/>\}/);
  assert.doesNotMatch(screen, /@\/components\/common\/UI/);
  assert.doesNotMatch(screen, /Back to onboarding|StatusBadge|NOT CONFIRMED PUBLIC/);
  // Business details, location and services live on the Business tab; this screen does not repeat them.
  assert.doesNotMatch(screen, /Business details|Location and service areas|onboarding\)\/services/);
  // Loading is a skeleton of the screen; a failed load uses the shared error and offline page.
  assert.match(screen, /<Loadable loading=\{loading\} skeleton=\{<VerificationSkeleton\/>\}>/);
  assert.match(screen, /<LoadError title="Your documents didn’t load" error=\{error\} onRetry=\{refresh\}\/>/);
});

test('statuses read in plain words with colour, and visibility fails closed', async () => {
  const screen = await read('app/(onboarding)/verification.tsx');
  for (const label of ["label:'Approved',tone:'ok'", "label:'Fix',tone:'bad'", "label:'In review',tone:'warn'"]) assert.ok(screen.includes(label), label);
  assert.match(screen, /title="Yes, you're visible"/);
  assert.match(screen, /title="Not yet"/);
  assert.match(screen, /else\{setListed\(false\);setListingError\(/);
  // A document that is not approved can be replaced by tapping its row.
  assert.match(screen, /onPress=\{canReplace\?\(\)=>replace\(record\.documentType\):undefined\}/);
});

test('Verification and visibility keeps its text short', async () => {
  const screen = await read('app/(onboarding)/verification.tsx');
  // Every row's second line is a few words, not a paragraph.
  for (const m of screen.matchAll(/sub[:=]["'`]([^"'`]+)["'`]/g)) assert.ok(m[1].length <= 60, `too long: ${m[1]}`);
  assert.doesNotMatch(screen, /verificationView|Your note:|Sending a document doesn't make you visible/);
});
