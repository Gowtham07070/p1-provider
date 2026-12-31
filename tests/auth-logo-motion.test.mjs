import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { LOGO_HANDOFF_MS, copyPlacement, glideOffset, isFreshArrival, localRect, sameOffset } from '../services/logo-motion.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('logo glide: starts on the leaving logo, centre to centre, and ends on the arriving logo’s own place', () => {
  // Launch's 112 pt logo in the middle of the screen; the form's 84 pt logo near the top.
  const welcome = { x: 139, y: 320, width: 112, height: 112 };
  const form = { x: 153, y: 194, width: 84, height: 84 };
  assert.deepEqual(glideOffset(welcome, form), { dx: 0, dy: 140, scale: 112 / 84 });
  assert.deepEqual(glideOffset(form, welcome), { dx: 0, dy: -140, scale: 84 / 112 });
  assert.deepEqual(glideOffset(form, form), { dx: 0, dy: 0, scale: 1 });
  assert.equal(sameOffset({ dx: 0, dy: 140, scale: 1.3333 }, { dx: 0.2, dy: 139.8, scale: 1.3334 }), true);
  assert.equal(sameOffset({ dx: 0, dy: 140, scale: 1.3333 }, { dx: 0, dy: 141, scale: 1.3333 }), false);
});

test('logo hand-off: only a recent logo remembered for this direction arrives, and never with reduced motion', () => {
  const now = 10_000;
  const pending = { direction: 'forward', at: now - 100 };
  assert.equal(isFreshArrival(pending, 'forward', now, false), true);
  assert.equal(isFreshArrival(pending, 'back', now, false), false);
  assert.equal(isFreshArrival(pending, 'forward', now, true), false);
  assert.equal(isFreshArrival({ direction: 'forward', at: now - LOGO_HANDOFF_MS }, 'forward', now, false), false);
  assert.equal(isFreshArrival(null, 'forward', now, false), false);
});

test('logo copies are drawn in the overlay’s own coordinates, not the screen’s', () => {
  const rect = { x: 153, y: 194, width: 84, height: 84 };
  assert.deepEqual(localRect(rect, { x: 0, y: 24 }), { x: 153, y: 170, width: 84, height: 84 });
  assert.deepEqual(copyPlacement(rect, { x: 0, y: 24 }, 96), { x: 147, y: 164, scale: 84 / 96 });
});

test('the partner auth motion is the customer app’s: the arriving logo glides from the leaving one, with no guessed landing spot', async () => {
  const [motion, customer] = await Promise.all([read('ui/AuthMotion.tsx'), read('../user/src/components/AuthMotion.tsx').catch(() => null)]);
  const hook = motion.split('export function useArrivingLogo')[1].split('/* ---------- Sign-in progress overlay')[0];
  // Hidden from its first frame, nodes built once per glide, never measured mid-glide, the bridge goes as the glide starts.
  assert.match(hook, /const \[arriving\] = useState\(\(\) => arrivalPending\(direction\)\)/);
  assert.equal((hook.match(/new Animated\.Value\(arriving \? 0 : 1\)/g) || []).length, 2);
  assert.match(hook, /const transform = useMemo\(\(\) => from \? \[/);
  assert.match(hook, /if \(!sameOffset\(fromRef\.current, next\)\)/);
  assert.match(hook, /if \(busy\.current\) await new Promise<void>\(done => settledWaiters\.current\.push\(done\)\)/);
  assert.match(hook, /requestAnimationFrame\(\(\) => \{\n\s+clearBridge\(\);\n\s+Animated\.parallel/);
  assert.match(hook, /duration: back \? BACK_MS : FORWARD_MS, easing: back \? EASE_BACK : EASE_NATIVE/);
  assert.match(hook, /delay: back \? 240 : 500, duration: back \? 420 : 280/);
  assert.match(motion, /returning\.get\(direction\)\?\.\(rect\);/);
  // The old flight to a guessed spot (and its mid-air correction) is gone.
  assert.doesNotMatch(motion, /openForm|closeForm|subLines|const guess|flyTo/);
  // The same hook body as the customer app's, when both apps are checked out side by side.
  if (customer) {
    const theirs = customer.split('export function useArrivingLogo')[1].split('/* ---------- Home header logo registry')[0];
    const norm = s => s.replace(/\/\/[^\n]*|\/\*\*[\s\S]*?\*\//g, '').replace(/back \? (760|BACK_MS) : (850|FORWARD_MS), easing: back \? (BACK_EASE|EASE_BACK) : (NATIVE_EASE|EASE_NATIVE)/, 'D').replace(/rect: \(\) => own\.current \?\? null, /, '').replace(/OUT_EASE|EASE_OUT/g, 'OUT').replace(/ComponentRef<typeof View>|ViewType/g, 'V').replace(/\s+/g, ' ').trim();
    assert.equal(norm(hook), norm(theirs));
  }
});

test('sign-in overlay: copy drawn before the form logo hides, returns to the logo’s current place, stable nodes and context', async () => {
  const motion = await read('ui/AuthMotion.tsx');
  const provider = motion.split('export function AuthMotionProvider')[1];
  assert.match(provider, /moving\.setValue\(1\);\n[^\n]*\n\s+await nextFrame\(\);\n\s+slots\.form\.setValue\(0\);/);
  // The overlay takes touches from the tap on (it is still invisible while the keyboard closes): stage is set before any wait.
  const run = provider.split('const runAuth = useCallback')[1];
  assert.ok(run.indexOf("setStage({ mode: run.mode, state: 'working' });") < run.indexOf('await keyboardClosed(1200);'));
  // A sign-in or sign-up that goes on to the code step opens it under the overlay and lands the logo on its logo.
  assert.match(run, /const landed = nextLayout\('form', 1500\);\n\s+try \{ router\.replace\(next\); \}/);
  assert.match(run, /if \(!outcome\.ok && outcome\.next\) \{[\s\S]*?const target = await openNext\(outcome\.next, showTick\);/);
  assert.match(run, /destination = await openNext\(outcome\.next, showTick\);/);
  // Whatever throws, nothing of the overlay stays drawn over the app.
  assert.match(run, /spinning\?\.stop\(\); spin\.stopAnimation\(\);[\s\S]*?backdrop\.setValue\(0\); decor\.setValue\(0\); tick\.setValue\(0\);/);
  // The ring stays where the run started, even when a keyboard opening underneath shrinks the window.
  assert.match(run, /setCenter\(\{ x: root\.width \/ 2, y: root\.height \/ 2 \}\)/);
  assert.match(provider, /<View style=\{\[styles\.mark, center \? \{ left: center\.x - 71, top: center\.y - 71, marginLeft: 0, marginTop: 0 \} : null\]\}>/);
  // Today fades in 180 ms after the logo starts for its brand bar.
  assert.match(run, /play\(fade\(reveal, 1, reduced \? 0 : 600, EASE_NATIVE, reduced \? 0 : 180\)\)/);
  assert.match(provider, /const back = \(await settledRect\(\(\) => measureSlot\('form'\)\)\) \?\? rects\.current\.form \?\? source;/);
  assert.match(provider, /copyPlacement\(rect, origin\.current, MOVING\)/);
  assert.match(provider, /setBridge\(rect \? localRect\(rect, origin\.current\) : null\)/);
  for (const node of ['rotate', 'tickScale', 'tickOpacity', 'movingLogo']) assert.match(provider, new RegExp(`const ${node} = useMemo\\(`));
  assert.doesNotMatch(provider.split('return (\n    <Context.Provider')[1], /interpolate\(/);
  // Measured once the keyboard has closed: on Android the window is shorter while it is up, and the logo stopped above the ring.
  assert.match(motion, /export const keyboardClosed = \(ms: number\) => new Promise<void>\(resolve => \{\n\s+if \(Platform\.OS !== 'android' \|\| !Keyboard\.isVisible\(\)\) return resolve\(\);/);
  assert.match(motion, /Keyboard\.addListener\('keyboardDidHide', finish\)/);
  assert.match(provider, /await keyboardClosed\(1200\);\n\s+if \(run\.scrollToTop\) \{ run\.scrollToTop\(\); await nextFrame\(\); \}\n[^\n]*\n\s+const source = \(await settledRect\(\(\) => measureSlot\('form'\)\)\) \?\? rects\.current\.form;\n\s+const root = await measure\(rootRef\.current\);/);
  // Readings repeat until two a frame apart agree.
  assert.match(motion, /export async function settledRect\(read: \(\) => Promise<Rect \| null>, frames = 12\)/);
  // Only the view that registered a slot clears it (a swapped form unmounts after the new one mounts).
  assert.match(provider, /if \(views\.current\[slot\] === view\) views\.current\[slot\] = null;/);
});

test('Launch and the forms hand the logo over on the next frame, through Back too', async () => {
  const [welcome, form, login, register, verify] = await Promise.all(
    ['app/(auth)/welcome.tsx', 'components/auth/AuthForm.tsx', 'app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/verify-email.tsx'].map(read),
  );
  assert.match(welcome, /rememberLogo\(rect, 'forward'\); requestAnimationFrame\(navigate\)/);
  assert.match(welcome, /const shared = useArrivingLogo\('back'\)/);
  assert.match(welcome, /const settle = useMemo\(\(\) => \(\{ opacity: Animated\.multiply\(fade, shared\.reveal\)/);
  assert.match(welcome, /outputRange: \[1\.285, 1\]/);
  assert.match(welcome, /if \(shared\.arriving \|\| motionReduced\(\)\) \{ fade\.setValue\(1\); logoIn\.setValue\(1\); return; \}/);
  assert.match(form, /const logo = useArrivingLogo\('forward'\)/);
  assert.match(form, /rememberLogo\(rect, 'back'\);\n\s+requestAnimationFrame\(navigate\);/);
  assert.match(form, /BackHandler\.addEventListener\('hardwareBackPress', \(\) => \{ if \(!authMotionRunning\(\)\) goBack\(\); return true; \}\)/);
  assert.match(form, /return \{ logo, fade: logo\.reveal, ready,/);
  // The form's logo is the arriving logo: its ref, layout and glide style, around the slot the sign-in overlay starts from.
  assert.match(form, /<Animated\.View ref=\{logo\.ref\} collapsable=\{false\} onLayout=\{logo\.onLayout\} style=\{logo\.style\}>\n\s+<MotionLogo slot="form" size=\{84\} rounded=\{20\} \/>/);
  // Back with the keyboard up (Android): it closes first, so Launch's logo is measured at full height and never jumps mid-glide.
  assert.match(form, /if \(Platform\.OS === 'android' && Keyboard\.isVisible\(\)\) \{\n\s+Keyboard\.dismiss\(\);\n\s+await keyboardClosed\(1200\);\n[^\n]*\n\s+await settledRect\(logo\.measureNow\);\n\s+await new Promise<void>\(done => requestAnimationFrame\(\(\) => done\(\)\)\);\n\s+\}\n\s+const rect = await logo\.measureNow\(\);\n\s+rememberLogo\(rect, 'back'\);/);
  // A see-through arriving form ignores stray taps.
  assert.match(form, /const enteringUntil = useRef\(logo\.arriving \? Date\.now\(\) \+ 900 : 0\);/);
  for (const screen of [login, register, verify]) {
    assert.match(screen, /chromeOpacity=\{fade\}/);
    assert.match(screen, /const submit = \(\) => \{\n\s+if \(isBusy\(\) \|\| !ready\(\)\) return;/);
  }
  // Launch knows about a pending sign-up while a form covers it, so the Finish verifying button never appears mid-glide.
  assert.match(welcome, /useEffect\(\(\) => pendingSignUp\.subscribe\(record => setPending\(fresh\(record\)\)\), \[\]\);/);
  assert.doesNotMatch(welcome.split('useFocusEffect(')[1].split('}, [shared.play]')[0], /pendingSignUp/);
  for (const screen of [login, register, verify]) assert.match(screen, /<FormLogo logo=\{logo\} \/>/);
  // Everything under the logo fades in with the form, links included, as on the customer app: nothing shows alone during the glide.
  for (const screen of [login, verify]) {
    const body = screen.split('<FormLogo logo={logo} />')[1];
    assert.match(body, /^\s*<Animated\.View style=\{\{ opacity: fade \}\}>[\s\S]*<\/Animated\.View>\s*<\/Screen>/);
  }
});
