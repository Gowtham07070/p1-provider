import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { aboutChatAt, notificationIdFromPushData, pushPlan, pushTag, targetFromPushData } from '../services/push-data.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const id = '9f1c2d3e-4b5a-4c6d-8e7f-001122334455';

test('a tapped push: Keystone’s target (a JSON string) and notification id are read; anything else is ignored', () => {
  assert.deepEqual(targetFromPushData({ target: JSON.stringify({ screen: 'BOOKING', params: { bookingId: id, n: 3 } }) }), { screen: 'BOOKING', params: { bookingId: id } });
  assert.deepEqual(targetFromPushData({ target: { screen: 'INQUIRY', params: { requestId: id } } }), { screen: 'INQUIRY', params: { requestId: id } });
  assert.equal(targetFromPushData({ target: 'not json' }), null);
  assert.equal(targetFromPushData({}), null);
  assert.equal(targetFromPushData(null), null);
  assert.equal(notificationIdFromPushData({ notificationId: id }), id);
  assert.equal(notificationIdFromPushData({ notificationId: '../x' }), null);
});

test('a push about the chat open on screen stays quiet; one Firebase drew is found by its tag', () => {
  const data = { target: JSON.stringify({ screen: 'CONVERSATION', params: { conversationId: id } }) };
  assert.equal(aboutChatAt(data, `/conversations/${id}`), true);
  assert.equal(aboutChatAt(data, '/conversations/another'), false);
  assert.equal(aboutChatAt(data, '/(tabs)/messages'), false);
  assert.equal(aboutChatAt({ target: JSON.stringify({ screen: 'BOOKING', params: { bookingId: id } }) }, `/conversations/${id}`), false);
  assert.equal(aboutChatAt(data, null), false);
  assert.equal(pushTag(`expo-notifications://foreign_notifications?tag=${id}&id=0`), id);
  assert.equal(pushTag('a3c1-local-id'), null);
  assert.equal(pushTag(undefined), null);
});

test('asking for push: once after sign-in, never again after "Not now", and only on Android', () => {
  assert.equal(pushPlan({ platform: 'android', status: 'granted', canAskAgain: true, askedBefore: true }), 'register');
  assert.equal(pushPlan({ platform: 'android', status: 'undetermined', canAskAgain: true, askedBefore: false }), 'ask');
  assert.equal(pushPlan({ platform: 'android', status: 'undetermined', canAskAgain: true, askedBefore: true }), 'ask-later');
  assert.equal(pushPlan({ platform: 'android', status: 'denied', canAskAgain: false, askedBefore: true }), 'off');
  assert.equal(pushPlan({ platform: 'ios', status: 'granted', canAskAgain: true, askedBefore: true }), 'unsupported');
});

test('the phone registers its native Firebase token (Keystone sends through Firebase, so an Expo token would be dropped) on channel "updates"', async () => {
  const push = await read('services/push.ts');
  assert.match(push, /Notifications\.getDevicePushTokenAsync\(\)/);
  assert.doesNotMatch(push, /getExpoPushTokenAsync/);
  assert.match(push, /export const PUSH_CHANNEL = 'updates';/);
  assert.match(push, /api\.post\('\/notifications\/devices', \{ token: sent, platform: 'ANDROID'/);
  // The same token is sent once (asking for it also fires the token listener), and a session that ends drops the phone's token.
  assert.match(push, /if \(value === registered\) return 'registered';\n\s+if \(sending\?\.token === value\) return sending\.done;/);
  assert.match(push, /void Notifications\.unregisterForNotificationsAsync\(\)/);
  assert.match(push, /export const forgetPushRegistration = \(\) => \{ registered = null; sending = null; endPushOnThisPhone\(\); \};/);
  assert.match(push, /\|\| pushTag\(item\.request\.identifier\) === notificationId\)/);
  assert.match(push, /const quiet = aboutOpenChat\(notification\.request\.content\.data\);/);
  assert.match(push, /api\.post\('\/notifications\/devices\/remove', \{ token \}\)/);
  assert.match(push, /export const pushSupported = Platform\.OS === 'android' && !isRunningInExpoGo\(\);/);
});

test('push is connected at the root, signing out takes the phone back first, and a tap opens what it is about', async () => {
  const [layout, auth, bridge, opener] = await Promise.all(['app/_layout.tsx', 'providers/AuthProvider.tsx', 'components/PushBridge.tsx', 'services/open-notification.ts'].map(read));
  assert.match(layout, /<\/Stack><\/OfflineBar><PushBridge\/>/);
  // Signing out everywhere asks Keystone first, while still signed in, and only then forgets this phone's push (Keystone ended every
  // phone's push, and the session can no longer ask it to). Signing out this phone unregisters first, as that needs the session; the live
  // count closes in every case.
  assert.match(auth, /signOut: async \(\{ everywhere = false \}: \{ everywhere\?: boolean \} = \{\}\) => \{\n\s+if \(everywhere\) \{\n(?:\s*\/\/[^\n]*\n)*\s+try \{ await api\.post\('\/auth\/logout', \{ everywhere: true \}\); \}\n\s+catch \(error\) \{ if \(await accessToken\(\)\) throw error; \}\n(?:\s*\/\/[^\n]*\n)*\s+forgetPushRegistration\(\);\n\s+\}\n(?:\s*\/\/[^\n]*\n)*\s+try \{ if \(!everywhere\) \{ await unregisterFromPush\(\); await api\.post\('\/auth\/logout'\); \} \} finally \{ disconnectNotificationLive\(\);/);
  assert.match(auth, /onSessionExpired\(\(\) => \{ forgetPushRegistration\(\); disconnectNotificationLive\(\);/);
  assert.match(bridge, /open\(Notifications\.getLastNotificationResponse\(\)\);/);
  assert.match(bridge, /if \(signedInRef\.current\) go\(tapped\);\n[^\n]*\n\s+else if \(!readyRef\.current\) pending\.current = tapped;/);
  assert.match(bridge, /if \(ready && !user\?\.id\) \{ pending\.current = null; return; \}/);
  assert.match(bridge, /if \(state !== 'active' \|\| isPushRegistered\(\)\) return;/);
  assert.match(bridge, /useEffect\(\(\) => \{ setOpenPath\(path \?\? null\); \}, \[path\]\);/);
  assert.match(bridge, /void openNotification\(\{ \.\.\.tapped, fromPush: true,/);
  assert.match(bridge, /Notifications\.addPushTokenListener/);
  assert.match(bridge, /connectNotificationLive\(user\.id\)/);
  // A new enquiry opens the lead invitation; a read push leaves the notification shade.
  assert.match(opener, /if \(target\?\.screen === 'INQUIRY' && typeof target\.params\?\.requestId === 'string'\)/);
  assert.match(opener, /if \(input\.id\) void dismissPushFor\(input\.id\);/);
});

test('the live count follows Keystone’s /notifications socket and is read again on reconnect and foreground', async () => {
  const live = await read('services/notification-live.ts');
  assert.match(live, /io\(`\$\{origin\}\/notifications`/);
  for (const event of ['notification:new', 'notification:read', 'notification:archived', 'notification:ready', 'notification:error']) assert.match(live, new RegExp(`live\\.on\\('${event}'`));
  assert.match(live, /auth: callback => \{ void accessToken\(\)\.then\(token => callback\(\{ token: token \?\? '' \}\)\); \}/);
  // Its own connection, and it comes back after Keystone closes it (an expired token), with a gap between tries.
  assert.match(live, /forceNew: true,/);
  assert.match(live, /live\.on\('disconnect', \(reason: string\) => \{ if \(reason === 'io server disconnect'\) renew\(\); \}\);/);
});

test('the Android build is set up for push like the customer app, and works without Firebase’s file', async () => {
  const [rootGradle, appGradle, manifest, colors, app, ignore] = await Promise.all(
    ['android/build.gradle', 'android/app/build.gradle', 'android/app/src/main/AndroidManifest.xml', 'android/app/src/main/res/values/colors.xml', 'app.json', '.gitignore'].map(read));
  assert.match(rootGradle, /classpath\('com\.google\.gms:google-services:4\.4\.2'\)/);
  assert.match(appGradle, /def firebaseConfig = rootProject\.file\("\.\.\/google-services\.json"\)\nif \(firebaseConfig\.exists\(\)\) \{/);
  assert.match(manifest, /<uses-permission android:name="android\.permission\.POST_NOTIFICATIONS"\/>/);
  assert.match(manifest, /default_notification_channel_id" android:value="updates"/);
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_icon" android:resource="@drawable\/notification_icon"/);
  assert.match(colors, /<color name="notification_icon_color">#147A7E<\/color>/);
  const plugin = JSON.parse(app).expo.plugins.find(p => Array.isArray(p) && p[0] === 'expo-notifications');
  assert.deepEqual(plugin?.[1], { icon: './assets/notification-icon.png', color: '#147A7E', defaultChannel: 'updates' });
  assert.match(ignore, /^\/google-services\.json$/m);
});

test('the Business tab has the push switch in an existing group: on, or ask, or the phone’s settings', async () => {
  const profile = await read('app/(tabs)/profile.tsx');
  assert.match(profile, /\{push \? <Cell icon="bell" title="When Keystone Partner is closed"/);
  assert.match(profile, /if \(push\.status === 'granted' \|\| !push\.canAskAgain\) \{ void openPushSettings\(\); return; \}/);
});
