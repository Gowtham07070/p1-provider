import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolveApiBaseUrl } from '../services/api-url.ts';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('release builds refuse a plain-http API address; development builds may use one', () => {
  assert.throws(() => resolveApiBaseUrl('http://10.0.0.5:3001/api/v1'), /HTTPS outside development/);
  assert.equal(resolveApiBaseUrl('http://10.0.0.5:3001/api/v1', { allowHttp: true }), 'http://10.0.0.5:3001/api/v1');
  assert.equal(resolveApiBaseUrl('https://keystone-sg.onrender.com'), 'https://keystone-sg.onrender.com/api/v1');
});

test('only session-creating requests skip the token refresh, so /auth/me and /auth/logout renew and retry', async () => {
  const api = await read('services/api.ts');
  const list = /const NO_REFRESH = \[([^\]]*)\]/.exec(api)?.[1] ?? '';
  for (const path of ['/auth/login', '/auth/register', '/auth/refresh']) assert.ok(list.includes(`'${path}'`), `${path} must skip refresh`);
  for (const path of ['/auth/me', '/auth/logout', "'/auth/'"]) assert.ok(!list.includes(path), `${path} must refresh`);
  assert.doesNotMatch(api, /url\?\.includes\('\/auth\/'\)/);
  assert.match(api, /allowHttp: typeof __DEV__ !== 'undefined' && __DEV__/);
});

test('a refresh that started before sign-out or an account switch cannot write its tokens', async () => {
  const api = await read('services/api.ts');
  assert.match(api, /export async function clearTokens\(\) \{\n  sessionGeneration \+= 1;/);
  assert.match(api, /const generation = sessionGeneration;/);
  assert.match(api, /if \(generation !== sessionGeneration\) return null;[\s\S]*await saveTokens\(data\.accessToken, data\.refreshToken\)/);
});

test('picked document copies are removed after upload and when the session ends', async () => {
  const [auth, media] = await Promise.all([read('providers/AuthProvider.tsx'), read('services/provider-media.ts')]);
  assert.match(auth, /onSessionExpired\(\(\) => \{[^}]*clearPickedFiles\(\)/);
  assert.match(auth, /signOut: async \(\{ everywhere = false \}: \{ everywhere\?: boolean \} = \{\}\) => \{[\s\S]*finally \{[^}]*clearPickedFiles\(\)/);
  assert.match(media, /discardPickedFile\(file\.uri\);\n  return received;/);
});

test('Sign out ends this phone only; "Sign out everywhere" is a second button in the same dialog and keeps the phone signed in if it fails', async () => {
  const [auth, profile] = await Promise.all([read('providers/AuthProvider.tsx'), read('app/(tabs)/profile.tsx')]);
  const signOut = auth.slice(auth.indexOf('signOut: async ('), auth.indexOf('}}>{children}'));
  // Keystone finds the session from the access token: the body carries only the choice, never a refresh or push token (a retried 401
  // resends the same body, and a rotated token in it would point at the wrong row).
  assert.deepEqual(signOut.match(/api\.post\('\/auth\/logout'[^)]*\)/g), ["api.post('/auth/logout', { everywhere: true })", "api.post('/auth/logout')"]);
  assert.doesNotMatch(signOut, /refreshToken|\btoken:/);
  // A failed everywhere call rethrows while the phone still has its session, before anything is cleared; plain Sign out always clears.
  assert.ok(signOut.indexOf('throw error;') < signOut.indexOf('finally {'));
  assert.match(auth, /signOut: \(options\?: \{ everywhere\?: boolean \}\) => Promise<void>;/);

  const prompt = /const signOutPrompt = \(\) => Alert\.alert\('Sign out\?', 'You will need your email and password to sign in again\.', \[\n([\s\S]*?)\n  \]\);/.exec(profile)?.[1] ?? '';
  assert.deepEqual([...prompt.matchAll(/\{ text: '([^']+)'/g)].map(match => match[1]), ['Sign out everywhere', 'Cancel', 'Sign out']);
  assert.match(prompt, /\{ text: 'Sign out everywhere', onPress: \(\) => void signOut\(\{ everywhere: true \}\)\.catch\(\(\) => Alert\.alert\('Couldn’t sign out everywhere', 'Check your connection and try again\.'\)\) \}/);
  assert.match(prompt, /\{ text: 'Sign out', style: 'destructive', onPress: \(\) => void signOut\(\)\.catch\(\(\) => undefined\) \}/);
  // No other control: the everywhere choice exists only inside that dialog.
  assert.equal(profile.match(/signOut\(\{ everywhere: true \}\)/g)?.length, 1);
  assert.equal(profile.match(/onPress=\{signOutPrompt\}/g)?.length, 1);
});

test('the shipped manifest forbids cleartext and drops permissions the app does not use', async () => {
  const manifest = await read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /<application [^>]*android:usesCleartextTraffic="false"/);
  for (const perm of ['SYSTEM_ALERT_WINDOW', 'USE_BIOMETRIC', 'USE_FINGERPRINT'])
    assert.match(manifest, new RegExp(`android\\.permission\\.${perm}" tools:node="remove"`));
  const debug = await read('android/app/src/debug/AndroidManifest.xml');
  assert.match(debug, /usesCleartextTraffic="true"[^>]*tools:replace="android:usesCleartextTraffic"/);
});

test('the camera and microphone are kept for photos and videos sent in chats, and asked for only when the camera opens', async () => {
  const [manifest, app] = await Promise.all([read('android/app/src/main/AndroidManifest.xml'), read('app.json')]);
  for (const perm of ['CAMERA', 'RECORD_AUDIO']) {
    assert.match(manifest, new RegExp(`<uses-permission android:name="android\\.permission\\.${perm}"/>`));
    assert.doesNotMatch(manifest, new RegExp(`android\\.permission\\.${perm}" tools:node="remove"`));
  }
  const expo = JSON.parse(app).expo;
  assert.ok(!expo.android.blockedPermissions.includes('android.permission.CAMERA'));
  assert.ok(!expo.android.blockedPermissions.includes('android.permission.RECORD_AUDIO'));
  const picker = expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-image-picker')[1];
  for (const key of ['photosPermission', 'cameraPermission', 'microphonePermission']) assert.match(picker[key], /in a chat/, key);
  const location = expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-location')[1];
  assert.match(location.locationWhenInUsePermission, /share a location in a chat/);
});

test('the app draws no map, so it carries no Google Maps key or key plumbing', async () => {
  const [manifest, gradle, app] = await Promise.all([read('android/app/src/main/AndroidManifest.xml'), read('android/app/build.gradle'), read('app.json')]);
  assert.doesNotMatch(manifest + gradle + app, /geo\.API_KEY|googleMapsApiKey|GOOGLE_MAPS_API_KEY|googleMaps|AIza[0-9A-Za-z_-]{20,}/);
  await assert.rejects(access(new URL('../app.config.ts', import.meta.url)), { code: 'ENOENT' });
});

test('release builds are never signed with the public debug key outside EAS', async () => {
  const gradle = await read('android/app/build.gradle');
  assert.match(gradle, /KEYSTONE_RELEASE_STORE_FILE/);
  assert.match(gradle, /release \{[\s\S]*?if \(signingConfigs\.findByName\('release'\) != null\) \{\n\s*signingConfig signingConfigs\.release[\s\S]*?System\.getenv\('EAS_BUILD'\) == 'true'[\s\S]*?signingConfig null/);
  assert.match(gradle, /throw new GradleException\('Release builds need a real signing key/);
});

test('ids placed in request paths are encoded', async () => {
  const client = await read('services/client.ts');
  assert.doesNotMatch(client, /\/\$\{(id|inquiryId)\}/);
});
