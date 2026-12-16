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
