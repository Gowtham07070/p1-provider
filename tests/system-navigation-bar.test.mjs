import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const ANDROID = 'android/app/src/main/java/com/keystone/events/provider';

test('the Android navigation bar follows the app theme, not the phone', async () => {
  const [activity, module, application, theme, bridge] = await Promise.all([
    read(`${ANDROID}/MainActivity.kt`), read(`${ANDROID}/KeystoneAppearancePackage.kt`), read(`${ANDROID}/MainApplication.kt`),
    read('constants/theme.tsx'), read('services/native-appearance.ts'),
  ]);
  // Native: no white contrast scrim, the bar coloured (or the window behind it on Android 15+), icons light or dark to match.
  assert.match(activity, /window\.isNavigationBarContrastEnforced = false/);
  assert.match(activity, /window\.decorView\.setBackgroundColor\(color\)/);
  assert.match(activity, /isAppearanceLightNavigationBars = !dark/);
  assert.match(activity, /Color\.parseColor\(if \(dark\) "#000000" else "#FFFFFF"\)/);
  assert.match(module, /override fun getName\(\) = "KeystoneAppearance"/);
  assert.match(application, /add\(KeystoneAppearancePackage\(\)\)/);
  // JS: synced on every theme change and when the app returns to the foreground.
  assert.match(theme, /syncSystemNavigationBar\(scheme==='dark',palettes\[scheme\]\.background\)/);
  assert.match(theme, /if\(state==='active'\)sync\(\)/);
  assert.match(theme, /syncNativeTheme\(preference\)/);
  assert.match(bridge, /NativeModules\.KeystoneAppearance/);
});
