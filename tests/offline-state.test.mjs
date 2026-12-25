import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { OFFLINE_MESSAGE, isOfflineError, isOnline, reportOnline, subscribeOnline } from '../services/network.ts';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
async function files(dir) {
  const out = [];
  for (const entry of await readdir(new URL(dir, root), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...await files(path)); else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

test('an error with no answer from Keystone counts as offline; an answer with an error status does not', () => {
  assert.equal(isOfflineError(OFFLINE_MESSAGE), true);
  assert.equal(isOfflineError({ code: 'NETWORK_ERROR', status: 0 }), true);
  assert.equal(isOfflineError('This item is no longer available.'), false);
  assert.equal(isOfflineError({ code: 'NOT_FOUND', status: 404 }), false);
  assert.equal(isOfflineError(''), false);
  assert.equal(isOfflineError(undefined), false);
});

test('the connection state tells listeners only when it changes', () => {
  const seen = [];
  const stop = subscribeOnline(value => seen.push(value));
  reportOnline(true);
  reportOnline(false);
  reportOnline(false);
  assert.equal(isOnline(), false);
  reportOnline(true);
  stop();
  reportOnline(false);
  reportOnline(true);
  assert.deepEqual(seen, [false, true]);
});

test('every API answer marks the app online and every unanswered request marks it offline', async () => {
  const api = await read('services/api.ts');
  assert.match(api, /api\.interceptors\.response\.use\(\(response\) => \{ reportOnline\(true\); return response; \}/);
  assert.match(api, /reportOnline\(!!error\.response\);/);
  assert.match(api, /status === 0 \? OFFLINE_MESSAGE/);
  assert.match(api, /\/health\/live/);
});

test('one offline strip for the whole app, mounted around every screen in the root layout', async () => {
  const layout = await read('app/_layout.tsx');
  assert.match(layout, /<OfflineBar><Stack /);
  assert.match(layout, /<\/Stack><\/OfflineBar>/);
  const scaffold = await read('ui/Scaffold.tsx');
  assert.doesNotMatch(scaffold, /OfflineStrip/, 'screens must not draw a second strip of their own');
  const bar = await read('ui/OfflineBar.tsx');
  assert.match(bar, /<SafeAreaInsetsContext\.Provider value=\{\{ \.\.\.insets, top: 0 \}\}>/, 'pages below the strip are not padded twice');
});

test('every page that could not load shows the same offline page, through LoadError', async () => {
  const feedback = await read('ui/Feedback.tsx');
  assert.match(feedback, /if \(offline\) return <OfflineState onRetry=\{onRetry\} \/>;/);
  assert.match(feedback, /if \(online && !wasOnline\.current && offline\) retry\.current\(\);/, 'it reloads by itself when the connection is back');
  const common = await read('components/common/UI.tsx');
  assert.match(common, /export function ErrorState\(.*<LoadError title=\{title\} error=\{message\} onRetry=\{onRetry\}\/>/, 'older screens use the same page');
  // No screen draws its own "didn't load" page any more.
  const ownErrorPages = [];
  for (const path of [...await files('app'), ...await files('components')]) {
    if (/<StateView icon="alert" tone="bad"/.test(await read(path))) ownErrorPages.push(path);
  }
  assert.deepEqual(ownErrorPages, []);
  for (const path of ['app/(tabs)/dashboard.tsx', 'app/(tabs)/enquiries.tsx', 'app/(tabs)/bookings.tsx', 'app/(tabs)/messages.tsx', 'app/leads/index.tsx',
    'app/leads/[id].tsx', 'app/bookings/[bookingId].tsx', 'app/quotations/index.tsx', 'app/assignments/index.tsx', 'app/tasks.tsx', 'app/notifications.tsx',
    'app/(onboarding)/index.tsx', 'app/(onboarding)/media.tsx', 'app/(onboarding)/location.tsx']) {
    assert.match(await read(path), /<LoadError /, path);
  }
});

test('retrying the quote form reloads it instead of leaving the screen', async () => {
  const create = await read('app/quotations/create.tsx');
  assert.match(create, /onRetry=\{\(\)=>\{setError\(''\);setLoading\(true\);setReload\(\(n\)=>n\+1\)\}\}/);
  assert.match(create, /\[inquiryId,revisionOf,reload\]/);
});

test('a storage outage while sending a photo does not blame the photo', async () => {
  const media = await read('services/provider-media.ts');
  assert.match(media, /if\(!response\.ok\)throw new Error\(receiveProblem\(response\.status,/);
  assert.match(media, /if\(status===503\|\|status===502\|\|status===504\)return `Keystone\\u2019s \$\{kind==='photo'\?'photo':'file'\} storage isn\\u2019t reachable right now\. Your \$\{noun\} is fine/);
  assert.doesNotMatch(media, /Check the file and retry with a new upload/);
});
