import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the native splash is held until the session is known, with a safety release', async () => {
  const layout = await read('app/_layout.tsx');
  assert.match(layout, /SplashScreen\.preventAutoHideAsync\(\)/);
  assert.match(layout, /useEffect\(\(\)=>\{if\(ready\)SplashScreen\.hide\(\);\},\[ready\]\);/);
  assert.match(layout, /setTimeout\(\(\)=>SplashScreen\.hide\(\),4000\)/);
});

test('the app opens from the saved account and checks the session in the background', async () => {
  const auth = await read('providers/AuthProvider.tsx');
  assert.match(auth, /if \(cached\?\.id\) \{ setUser\(cached\); checkLater = true; \} else await verify\(\);/);
  assert.match(auth, /finally \{ setReady\(true\); \}\n    if \(checkLater\) void verify\(\);/);
  // A late answer after sign-out must not bring the session back.
  assert.match(auth, /if \(!await SecureStore\.getItemAsync\('keystone\.access'\)\) return;/);
});

test('Android uses one splash on every version, in the app\'s own background colours', async () => {
  const [styles, light, dark, activity, appJson] = await Promise.all([
    read('android/app/src/main/res/values/styles.xml'), read('android/app/src/main/res/values/colors.xml'),
    read('android/app/src/main/res/values-night/colors.xml'), read('android/app/src/main/java/com/keystone/events/provider/MainActivity.kt'), read('app.json'),
  ]);
  assert.match(styles, /<style name="Theme\.App\.SplashScreen" parent="Theme\.SplashScreen">/);
  assert.match(styles, /windowSplashScreenAnimatedIcon">@drawable\/splashscreen_logo/);
  assert.match(styles, /postSplashScreenTheme">@style\/AppTheme/);
  assert.doesNotMatch(styles, /windowBackground">@drawable\/splashscreen_logo/);
  assert.match(light, /splashscreen_background">#F4FAF9/);
  assert.match(dark, /splashscreen_background">#0F1D1E/);
  assert.match(activity, /SplashScreenManager\.registerOnActivity\(this\)/);
  assert.doesNotMatch(activity, /^\s*setTheme\(R\.style\.AppTheme\)/m);
  const splash = JSON.parse(appJson).expo.plugins.find(p => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];
  assert.deepEqual([splash.backgroundColor, splash.dark.backgroundColor], ['#F4FAF9', '#0F1D1E']);
});
