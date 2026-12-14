import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { footerBottomPadding, hidesTabBarForKeyboard, keyboardAvoidingBehavior } from '../services/keyboard-policy.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const SKIP = new Set(['node_modules', 'android', 'ios', '.expo', 'tests', 'test', 'scripts', 'docs', 'assets']);
function sourceFiles(dir = root, found = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, found);
    else if (/\.tsx?$/.test(name)) found.push(relative(root, path));
  }
  return found;
}
const KEYBOARD_MODULE = 'ui/keyboard.tsx';

test('Android pads once at the root, iOS pads per screen, and modals pad themselves on both', () => {
  assert.equal(keyboardAvoidingBehavior('android', 'root'), 'padding');
  assert.equal(keyboardAvoidingBehavior('ios', 'root'), undefined);
  assert.equal(keyboardAvoidingBehavior('android', 'screen'), undefined);
  assert.equal(keyboardAvoidingBehavior('ios', 'screen'), 'padding');
  assert.equal(keyboardAvoidingBehavior('android', 'modal'), 'padding');
  assert.equal(keyboardAvoidingBehavior('ios', 'modal'), 'padding');
  assert.equal(keyboardAvoidingBehavior('web', 'root'), undefined);
  assert.equal(keyboardAvoidingBehavior('web', 'modal'), undefined);
});

test('the tab bar steps aside only while the keyboard is open on Android', () => {
  assert.equal(hidesTabBarForKeyboard('android', true), true);
  assert.equal(hidesTabBarForKeyboard('android', false), false);
  assert.equal(hidesTabBarForKeyboard('ios', true), false);
});

test('a footer keeps its safe-area gap except when it sits on the Android keyboard', () => {
  const base = { safeBottom: 24, minimum: 34, compact: 12 };
  assert.equal(footerBottomPadding({ ...base, platform: 'android', keyboardVisible: false }), 34);
  assert.equal(footerBottomPadding({ ...base, platform: 'android', keyboardVisible: true }), 12);
  assert.equal(footerBottomPadding({ ...base, platform: 'ios', keyboardVisible: true }), 34);
  assert.equal(footerBottomPadding({ ...base, safeBottom: 48, platform: 'ios', keyboardVisible: false }), 48);
});

test('the root layout wraps the navigator in the keyboard inset', () => {
  const layout = read('app/_layout.tsx');
  assert.match(layout, /import \{[^}]*KeyboardInsetRoot[^}]*\} from/);
  assert.match(layout, /<KeyboardInsetRoot[\s\S]*<Stack[\s\S]*<\/Stack>[\s\S]*<\/KeyboardInsetRoot>/);
});

test('every KeyboardAvoidingView takes its behaviour from the shared policy', () => {
  const offenders = [];
  for (const file of sourceFiles()) {
    if (file === KEYBOARD_MODULE) continue;
    const source = read(file);
    const views = source.match(/<KeyboardAvoidingView\b[^>]*>/g) ?? [];
    for (const view of views) if (!/behavior=\{keyboardBehavior\('(screen|modal)'\)\}/.test(view)) offenders.push(`${file}: ${view}`);
  }
  assert.deepEqual(offenders, []);
});

test('a modal with a text field lifts its content above the keyboard', () => {
  const offenders = [];
  for (const file of sourceFiles()) {
    const source = read(file);
    for (const [, body] of source.matchAll(/<Modal\b[\s\S]*?>([\s\S]*?)<\/Modal>/g)) {
      if (/<TextInput\b|<Field\b|<FormField\b|<Input\b/.test(body) && !body.includes("keyboardBehavior('modal')")) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test('the tab bar hides while the keyboard is open', () => {
  const bar = read('ui/TabBar.tsx');
  assert.match(bar, /if \(hidesTabBarForKeyboard\(Platform\.OS, keyboardVisible\)\) return null;/);
});
