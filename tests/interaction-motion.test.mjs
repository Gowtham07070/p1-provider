import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('tabs cross-fade quickly, and not at all with Reduce motion', async () => {
  const tabs = await read('app/(tabs)/_layout.tsx');
  assert.match(tabs, /animation:'fade' as const,transitionSpec:\{animation:'timing' as const,config:\{duration:150\}\}/);
  assert.match(tabs, /motionReduced\(\)\?\{animation:'none' as const\}:TAB_FADE/);
});

test('screens push with the same slide as the customer app', async () => {
  const layout = await read('app/_layout.tsx');
  assert.match(layout, /animation:reduceMotion\?'none':'ios_from_right',animationDuration:320,gestureEnabled:true/);
});

test('the tab bar animates its indicator, ticks on a tab change only, and re-tapping the open tab scrolls to the top', async () => {
  const [bar, scaffold, leads, messages] = await Promise.all([read('ui/TabBar.tsx'), read('ui/Scaffold.tsx'), read('app/(tabs)/enquiries.tsx'), read('app/(tabs)/messages.tsx')]);
  assert.match(bar, /if \(!focused && !event\.defaultPrevented\) \{ selectionTick\(\); navigateToTab\(route\.key\); \}/);
  assert.match(bar, /Animated\.spring\(selected, \{ toValue: focused \? 1 : 0, useNativeDriver: true/);
  assert.match(bar, /if \(motionReduced\(\)\) \{ selected\.setValue/);
  assert.match(bar, /minHeight: 48/);
  assert.match(scaffold, /useScrollToTop\(listRef/);
  // Leads and Messages sit on Screen, whose scroll view scrolls to the top when the open tab is tapped again.
  assert.match(leads, /<Screen tabs header=\{\{ kind: 'root', title: 'Leads'/);
  assert.match(messages, /<Screen tabs header=\{\{kind:'root',title:'Messages'/);
});

test('buttons sink on the native driver and only primary and destructive buttons give haptic feedback', async () => {
  const [button, haptics] = await Promise.all([read('ui/Button.tsx'), read('ui/haptics.ts')]);
  assert.match(button, /useNativeDriver: true/);
  assert.doesNotMatch(button, /marginTop: sink/);
  assert.match(button, /if \(variant === 'primary' \|\| variant === 'danger'\) pressFeedback\(\);/);
  assert.match(button, /if \(reduceMotion\(\)\) \{ sinkAnim\.setValue/);
  // Android haptics follow the system touch-feedback setting and exist on every Android version.
  assert.match(haptics, /AndroidHaptics\.Clock_Tick/);
  assert.match(haptics, /AndroidHaptics\.Virtual_Key/);
});

test('on Android, going back slides exactly like going in: 320 ms on the same easing for every part of the slide', async () => {
  const anim = name => read(`android/app/src/main/res/anim/${name}.xml`);
  const values = await read('android/app/src/main/res/values/transitions.xml');
  assert.match(values, /<integer name="keystone_screen_transition_ms">320<\/integer>/);
  const layout = await read('app/_layout.tsx');
  assert.match(layout, /animation:reduceMotion\?'none':'ios_from_right',animationDuration:320/);
  const parts = { foreground_open: ['100%', '0%'], background_open: ['0%', '-30%'], foreground_close: ['0%', '100%'], background_close: ['-30%', '0%'] };
  for (const [part, [from, to]] of Object.entries(parts)) {
    const xml = await anim(`rns_ios_from_right_${part}`);
    assert.match(xml, /android:duration="@integer\/keystone_screen_transition_ms"/, `${part} duration`);
    assert.match(xml, /android:interpolator="@android:interpolator\/fast_out_slow_in"/, `${part} easing`);
    assert.match(xml, new RegExp(`android:fromXDelta="${from}"[\\s\\S]*android:toXDelta="${to}"`), `${part} direction`);
  }
});

test('a disabled raised button is drawn flat and solid: no see-through 3D layers', async () => {
  const button = await read('ui/Button.tsx');
  assert.match(button, /const flat = disabled && !busy && raised;/);
  // Not faded as a whole (which let the edge and glow show through the face) ...
  assert.match(button, /opacity: disabled && !flat \? 0\.42 : 1/);
  // ... but one solid muted face, sunk where the edge would be, with grey text.
  assert.match(button, /if \(flat\) \{\s*return \(\s*<View style=\{\[faceStyle, \{ backgroundColor: t\.disabledFace/);
  assert.match(button, /const contentColor = flat \? t\.tertiary : labelColor;/);
});
