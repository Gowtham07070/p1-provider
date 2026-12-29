import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const {
  SHEET_OPEN_MS, SHEET_CLOSE_MS, offscreenDistance, createDismissGate,
  SWIPE_START_PX, SWIPE_CLOSE_SHARE, SWIPE_CLOSE_SPEED, SWIPE_OVERPULL_PX, SWIPE_CLOSE_MIN_MS, SWIPE_RETURN_MS, SHEET_RETURN_SPRING,
  claimsSwipe, dragOffset, dragScrim, releaseDecision, swipeCloseMs,
} = await import('../ui/sheetMotion.ts');

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
function sources(dir, found = []) {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) sources(path, found);
    else if (/\.tsx?$/.test(name)) found.push(path);
  }
  return found;
}

test('a sheet opens in about a quarter of a second and closes a little quicker', () => {
  assert.ok(SHEET_OPEN_MS >= 250 && SHEET_OPEN_MS <= 300, `open ${SHEET_OPEN_MS} ms`);
  assert.ok(SHEET_CLOSE_MS >= 180 && SHEET_CLOSE_MS <= 220, `close ${SHEET_CLOSE_MS} ms`);
  assert.ok(SHEET_CLOSE_MS < SHEET_OPEN_MS);
});

test('out of sight is the sheet\'s own height below the screen, or the whole window before it has been measured', () => {
  assert.equal(offscreenDistance(420, 800), 420);
  // Rounded up, so not even a hairline of the sheet shows at the bottom.
  assert.equal(offscreenDistance(419.4, 800), 420);
  assert.equal(offscreenDistance(null, 800), 800);
  assert.equal(offscreenDistance(undefined, 800), 800);
  assert.equal(offscreenDistance(0, 800), 800);
});

test('a close asked for several times runs once, and hands over only the first value, after the sheet has gone', () => {
  const gate = createDismissGate();
  const events = [];
  assert.equal(gate.closing, false);
  assert.equal(gate.request(() => events.push('picked 30 Dec')), true);
  assert.equal(gate.closing, true);
  // Another day tapped, and the back button, while the sheet slides away: ignored.
  assert.equal(gate.request(() => events.push('picked 31 Dec')), false);
  assert.equal(gate.request(), false);
  assert.deepEqual(events, [], 'nothing is handed over while the sheet is still leaving');
  // The slide out ends: the value, then the owner takes the sheet away.
  assert.equal(gate.finish(() => events.push('closed')), true);
  assert.deepEqual(events, ['picked 30 Dec', 'closed']);
  // A late second end (or request) changes nothing.
  assert.equal(gate.finish(() => events.push('closed again')), false);
  assert.equal(gate.request(() => events.push('late pick')), false);
  assert.deepEqual(events, ['picked 30 Dec', 'closed']);
});

test('closing without a value (dimmed page, back button) still takes the sheet away; an end before any close does nothing', () => {
  const gate = createDismissGate();
  let closed = 0;
  assert.equal(gate.finish(() => { closed += 1; }), false);
  assert.equal(closed, 0);
  assert.equal(gate.request(), true);
  assert.equal(gate.finish(() => { closed += 1; }), true);
  assert.equal(closed, 1);
});

test('the sheet is taken away even if handing over the value fails, so no invisible sheet is left blocking the screen', () => {
  const gate = createDismissGate();
  let closed = false;
  gate.request(() => { throw new Error('the screen threw'); });
  assert.throws(() => gate.finish(() => { closed = true; }), /the screen threw/);
  assert.equal(closed, true);
});

test('BottomSheet: the page dims in place (the backdrop fades) and only the sheet slides up', () => {
  const sheet = read('ui/BottomSheet.tsx');
  assert.match(read('ui/index.ts'), /export \{ BottomSheet, type SheetDismiss \} from '\.\/BottomSheet';/);
  // React Native's own slide moved the backdrop too: a dark block swept up the screen. Now the Modal does not animate at all...
  assert.match(sheet, /<Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose=\{close\}>/);
  assert.doesNotMatch(sheet, /'slide'|"slide"|'fade'|"fade"/);
  // ... the backdrop covers the screen in the theme's scrim colour and only its opacity changes ...
  assert.match(sheet, /<Animated\.View style=\{\[StyleSheet\.absoluteFill, \{ backgroundColor: t\.scrim, opacity: fade \}\]\}>/);
  assert.doesNotMatch(sheet, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'colours come from the theme');
  // ... and the sheet alone moves, from out of sight (a whole window down until measured, never a frame in place) to its place.
  assert.match(sheet, /const fade = useRef\(new Animated\.Value\(still \? 1 : 0\)\)\.current;/);
  assert.match(sheet, /const translateY = useRef\(new Animated\.Value\(still \? 0 : offscreenDistance\(null, windowHeight\)\)\)\.current;/);
  assert.match(sheet, /\{ transform: \[\{ translateY \}\] \}\]\}/);
  assert.match(sheet, /translateY\.setValue\(offscreenDistance\(sheetHeight\.current, windowHeight\)\);/);
  // Opening eases out, closing eases in (a swipe's close eases out, carrying on from the finger), both together.
  assert.match(sheet, /Animated\.timing\(fade, \{ toValue: 1, duration: SHEET_OPEN_MS, easing: Easing\.out\(/);
  assert.match(sheet, /Animated\.timing\(translateY, \{ toValue: 0, duration: SHEET_OPEN_MS, easing: Easing\.out\(/);
  assert.match(sheet, /const away = offscreenDistance\(sheetHeight\.current, latest\.current\.windowHeight\);/);
  assert.match(sheet, /const duration = swipe \? swipeCloseMs\(\{ \.\.\.swipe, height: away \}\) : SHEET_CLOSE_MS;/);
  assert.match(sheet, /Animated\.timing\(fade, \{ toValue: 0, duration, easing: swipe \? Easing\.out\(Easing\.quad\) : Easing\.in\(Easing\.quad\), useNativeDriver: true \}\)/);
  assert.match(sheet, /Animated\.timing\(translateY, \{ toValue: away, duration, easing: swipe \? Easing\.out\(Easing\.quad\) : Easing\.in\(Easing\.cubic\), useNativeDriver: true \}\)/);
  // Only opacity and transform move, so every animation runs on the native driver: open (2), close (2), and a swipe's spring back (2).
  const timings = sheet.match(/Animated\.timing\(/g) ?? [];
  const springs = sheet.match(/Animated\.spring\(/g) ?? [];
  assert.equal(timings.length, 5);
  assert.equal(springs.length, 1);
  assert.equal((sheet.match(/useNativeDriver: true/g) ?? []).length, timings.length + springs.length);
  assert.doesNotMatch(sheet, /useNativeDriver: false|Animated\.event|Animated\.decay/);
  assert.doesNotMatch(sheet, /react-native-reanimated|react-native-gesture-handler/);
  // Safe-area room under the content, the grabber and the screen-reader frame stay with the sheet.
  assert.match(sheet, /paddingBottom: Math\.max\(16, insets\.bottom \+ 8\)/);
  assert.match(sheet, /<View style=\{\[styles\.grabber, \{ backgroundColor: t\.separator \}\]\} \/>/);
  assert.match(sheet, /accessibilityViewIsModal/);
});

test('BottomSheet: every way out slides the sheet away first, once, and only then closes and hands over a value', () => {
  const sheet = read('ui/BottomSheet.tsx');
  // The dimmed page, the back button and the screen reader's escape gesture all go through the same animated close.
  assert.match(sheet, /const close = \(\) => \{ dismiss\(\); \};/);
  assert.match(sheet, /<Pressable style=\{styles\.fill\} onPress=\{close\} accessibilityRole="button" accessibilityLabel=\{closeLabel\} \/>/);
  assert.match(sheet, /onAccessibilityEscape=\{close\}/);
  assert.match(sheet, /onRequestClose=\{close\}/);
  assert.doesNotMatch(sheet, /onPress=\{onClosed\}|onRequestClose=\{onClosed\}|onAccessibilityEscape=\{onClosed\}/);
  // A choice made inside closes through the same path (children get `dismiss`).
  assert.match(sheet, /typeof children === 'function' \? children\(dismiss\) : children/);
  // Once only; delivered when the slide out has finished; nothing delivered to a screen that has gone.
  assert.match(sheet, /if \(!gate\.request\(after\)\) return false;/);
  assert.match(sheet, /const done = \(\) => \{ if \(alive\.current\) gate\.finish\(latest\.current\.onClosed\); \};/);
  assert.match(sheet, /\]\)\.start\(done\);/);
  assert.match(sheet, /return \(\) => \{ alive\.current = false; fade\.stopAnimation\(\); translateY\.stopAnimation\(\); \};/);
  // Nothing takes a tap while it leaves.
  // Fabric: a plain layout view is flattened away, and pointerEvents 'none' turns it back into a real one; switching that on as the sheet
  // starts leaving rebuilt the native views under it mid-slide. The root stays one real view from the start.
  assert.match(sheet, /<View collapsable=\{false\} style=\{styles\.fill\} pointerEvents=\{closing \? 'none' : 'auto'\}>/);
  // The open never starts after a close was asked for, and onOpened (to focus a search box) waits for the slide in to finish.
  assert.match(sheet, /if \(opened\.current \|\| gate\.closing\) return;/);
  assert.match(sheet, /\]\)\.start\(\(\{ finished \}\) => \{\n\s+if \(!finished \|\| !alive\.current \|\| gate\.closing\) return;\n\s+resting\.current = true;\n\s+latest\.current\.onOpened\?\.\(\);\n\s+\}\);/);
});

test('BottomSheet with Reduce motion: shows and hides at once, still closing once', () => {
  const sheet = read('ui/BottomSheet.tsx');
  assert.match(sheet, /const \[still\] = useState\(\(\) => reduceMotion\(\)\);/);
  assert.match(sheet, /if \(still\) \{ resting\.current = true; latest\.current\.onOpened\?\.\(\); return; \}/);
  assert.match(sheet, /if \(still\) \{ done\(\); return true; \}/);
  // A swipe still follows the finger (the move handler does not look at Reduce motion), but letting go closes or snaps back at once.
  const move = sheet.slice(sheet.indexOf('onPanResponderMove:'), sheet.indexOf('onPanResponderTerminationRequest:'));
  assert.doesNotMatch(move, /still/);
  assert.match(sheet, /if \(still\) \{ translateY\.setValue\(0\); fade\.setValue\(1\); resting\.current = true; return; \}/);
});

test('BottomSheet keeps a sheet with a text field above the keyboard without fighting the slide', () => {
  const sheet = read('ui/BottomSheet.tsx');
  // The keyboard padding moves the dock that holds the sheet; the slide moves the sheet inside it.
  assert.match(sheet, /<KeyboardAvoidingView behavior=\{keyboardBehavior\('modal'\)\} style=\{styles\.dock\} pointerEvents="box-none">\{sheet\}<\/KeyboardAvoidingView>/);
  assert.match(sheet, /dock: \{ flex: 1, justifyContent: 'flex-end' \}/);
});

test('no overlay in the app slides up as a whole: a see-through Modal (a dimmed backdrop with a sheet) never uses the slide', () => {
  const offenders = [];
  for (const file of [...sources('app'), ...sources('components'), ...sources('ui')]) {
    const source = read(file);
    for (const match of source.matchAll(/<Modal\b[^\n]*/g)) {
      if (/\btransparent\b/.test(match[0]) && /'slide'|"slide"/.test(match[0])) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test('a swipe is taken over only once it is clearly a swipe down: past a few dp, and more down than sideways', () => {
  assert.ok(SWIPE_START_PX >= 4 && SWIPE_START_PX <= 10, `slop ${SWIPE_START_PX}`);
  assert.equal(claimsSwipe(0, SWIPE_START_PX + 1), true);
  assert.equal(claimsSwipe(-3, 20), true);
  // Not yet: a tap that wobbles, on the title or a header's button, stays a tap.
  assert.equal(claimsSwipe(0, SWIPE_START_PX), false);
  assert.equal(claimsSwipe(2, 3), false);
  // Not sideways (a header's chips), and never upwards.
  assert.equal(claimsSwipe(12, 10), false);
  assert.equal(claimsSwipe(-12, 12), false);
  assert.equal(claimsSwipe(0, -20), false);
});

test('dragged, the sheet follows the finger down and gives only a little when pulled up', () => {
  for (const dy of [0, 1, 37.5, 200, 640]) assert.equal(dragOffset(dy), dy);
  // Up: a third of the pull at first, then less and less, never past the cap.
  assert.ok(Math.abs(dragOffset(-3) - -1) < 0.1, `${dragOffset(-3)}`);
  assert.equal(dragOffset(-SWIPE_OVERPULL_PX * 3), -SWIPE_OVERPULL_PX / 2);
  let previous = 0;
  for (const pull of [1, 5, 20, 60, 200, 1000, 10000]) {
    const offset = dragOffset(-pull);
    assert.ok(offset < previous, `keeps moving up a little (${pull})`);
    assert.ok(offset > -SWIPE_OVERPULL_PX, `never past the cap (${pull}: ${offset})`);
    assert.ok(-offset <= pull / 3 + 1e-9, `held back (${pull}: ${offset})`);
    previous = offset;
  }
  assert.ok(SWIPE_OVERPULL_PX > 0 && SWIPE_OVERPULL_PX <= 16, 'small enough for the skirt under the sheet to cover');
  assert.equal(dragOffset(Number.NaN), 0);
});

test('dragged, the page behind lightens in step with the sheet going down', () => {
  assert.equal(dragScrim(0, 400), 1);
  assert.equal(dragScrim(100, 400), 0.75);
  assert.equal(dragScrim(200, 400), 0.5);
  assert.equal(dragScrim(400, 400), 0);
  assert.equal(dragScrim(520, 400), 0, 'never below clear');
  assert.equal(dragScrim(-30, 400), 1, 'pulled up: no darker than open');
  // The height not known: stays as dim as open rather than dividing by nothing.
  assert.equal(dragScrim(100, null), 1);
  assert.equal(dragScrim(100, 0), 1);
  assert.equal(dragScrim(Number.NaN, 400), 1);
});

test('let go, the sheet closes past 30% of its height or on a flick down, and otherwise goes back', () => {
  assert.equal(SWIPE_CLOSE_SHARE, 0.3);
  assert.equal(SWIPE_CLOSE_SPEED, 1);
  const height = 400;
  assert.equal(releaseDecision({ dy: 121, vy: 0, height }), 'close');
  assert.equal(releaseDecision({ dy: 120, vy: 0, height }), 'return', 'exactly 30% is not past it');
  assert.equal(releaseDecision({ dy: 60, vy: 0.4, height }), 'return');
  // A flick: however short the swipe.
  assert.equal(releaseDecision({ dy: 30, vy: 1.4, height }), 'close');
  assert.equal(releaseDecision({ dy: 30, vy: 1, height }), 'return');
  assert.equal(releaseDecision({ dy: -8, vy: 0, height }), 'return');
  // Not measured: only a flick can tell.
  assert.equal(releaseDecision({ dy: 300, vy: 0, height: null }), 'return');
  assert.equal(releaseDecision({ dy: 300, vy: 2, height: 0 }), 'close');
  assert.equal(releaseDecision({ dy: Number.NaN, vy: Number.NaN, height }), 'return');
});

test("a swipe's close carries on from the finger at about its speed, never slower than a normal close nor a blink", () => {
  assert.ok(SWIPE_CLOSE_MIN_MS >= 100 && SWIPE_CLOSE_MIN_MS < SHEET_CLOSE_MS);
  // Eased out, it starts at twice its average speed: 150 dp left at 2 dp/ms takes 150 ms.
  assert.equal(swipeCloseMs({ dy: 250, vy: 2, height: 400 }), 150);
  // A slow let go past 30%: the normal close's length.
  assert.equal(swipeCloseMs({ dy: 200, vy: 0.3, height: 400 }), SHEET_CLOSE_MS);
  assert.equal(swipeCloseMs({ dy: 200, vy: 0, height: 400 }), SHEET_CLOSE_MS);
  assert.equal(swipeCloseMs({ dy: 200, vy: -1, height: 400 }), SHEET_CLOSE_MS);
  // A hard fling nearly at the edge: still seen leaving.
  assert.equal(swipeCloseMs({ dy: 380, vy: 4, height: 400 }), SWIPE_CLOSE_MIN_MS);
  for (const dy of [0, 50, 150, 399, 450]) for (const vy of [0.2, 1, 3, 8]) {
    const ms = swipeCloseMs({ dy, vy, height: 400 });
    assert.ok(ms >= SWIPE_CLOSE_MIN_MS && ms <= SHEET_CLOSE_MS, `${dy}/${vy}: ${ms}`);
  }
});

test('let go short, the sheet springs back without bouncing past its place, and settles quickly', () => {
  const { stiffness, damping, mass, overshootClamping } = SHEET_RETURN_SPRING;
  assert.equal(overshootClamping, true);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  assert.ok(zeta >= 1 && zeta <= 1.1, `critically damped, not sluggish (zeta ${zeta.toFixed(3)})`);
  assert.ok(Object.isFrozen(SHEET_RETURN_SPRING));
  // Simulated from 300 dp down: it never crosses its place and is within a pixel of it in 0.4 s.
  let x = 300, v = 0, crossed = false, at400 = Infinity;
  for (let ms = 1; ms <= 1000; ms += 1) {
    const dt = 0.001;
    v += ((-stiffness * x - damping * v) / mass) * dt;
    x += v * dt;
    if (x < 0) crossed = true;
    if (ms === 400) at400 = x;
  }
  assert.equal(crossed, false);
  assert.ok(at400 < 1, `${at400.toFixed(2)} dp left at 400 ms`);
  assert.ok(SWIPE_RETURN_MS >= 150 && SWIPE_RETURN_MS <= 300, `the dimming comes back in ${SWIPE_RETURN_MS} ms`);
});

test('BottomSheet: only the top of the sheet (grabber, title, header) takes the swipe; the content keeps its taps and scrolling', () => {
  const sheet = read('ui/BottomSheet.tsx');
  assert.match(sheet, /import \{\n\s+Animated, Easing, KeyboardAvoidingView, Modal, PanResponder,/);
  assert.match(sheet, /from 'react-native';/);
  // One responder, made once (a swipe in progress survives a re-render), spread on exactly one view: the handle.
  assert.match(sheet, /const \[swipe\] = useState\(\(\) => PanResponder\.create\(\{/);
  assert.equal((sheet.match(/PanResponder\.create\(/g) ?? []).length, 1);
  assert.equal((sheet.match(/panHandlers/g) ?? []).length, 1);
  assert.match(sheet, /<View collapsable=\{false\} style=\{styles\.handle\} \{\.\.\.swipe\.panHandlers\}>/);
  // The handle holds the grabber, the title and the sheet's own header, and closes before the content starts.
  const open = sheet.indexOf('<View collapsable={false} style={styles.handle}');
  const end = sheet.indexOf('</View>', open);
  const handle = sheet.slice(open, end);
  assert.match(handle, /<View style=\{\[styles\.grabber, \{ backgroundColor: t\.separator \}\]\} \/>/);
  assert.match(handle, /\{title \? <Text style=\{\[type\.sub, styles\.title, \{ color: t\.secondary \}\]\}>\{title\}<\/Text> : null\}/);
  assert.match(handle, /\{header\}/);
  assert.doesNotMatch(handle, /children/);
  assert.ok(sheet.indexOf("typeof children === 'function' ? children(dismiss) : children") > end, 'the content is outside the handle');
  // Not on the sheet as a whole: the sheet's own view carries no handlers.
  const sheetView = sheet.slice(sheet.indexOf('<Animated.View\n      accessibilityViewIsModal'), open);
  assert.doesNotMatch(sheetView, /panHandlers|onResponder|onStartShouldSet|onMoveShouldSet/);
  // Edge to edge across the top, from its very top.
  assert.match(sheet, /handle: \{ marginHorizontal: -SIDE, paddingHorizontal: SIDE, paddingTop: 8 \}/);
  assert.match(sheet, /sheet: \{ borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: SIDE \}/);
  // Never at the start of a touch, never by capture: a tap on the title or a header button stays theirs until it is clearly a swipe.
  assert.doesNotMatch(sheet, /onStartShouldSetPanResponder|ShouldSetPanResponderCapture/);
  assert.match(sheet, /onMoveShouldSetPanResponder: \(_event, \{ dx, dy \}\) => resting\.current && !gate\.closing && claimsSwipe\(dx, dy\),/);
  assert.match(sheet, /onPanResponderTerminationRequest: \(\) => false,/);
  // The handle cannot be focused, so it has nothing to say to a screen reader: closing stays with the backdrop, Back and escape.
  assert.doesNotMatch(handle, /accessible|accessibilityLabel|accessibilityHint|accessibilityRole/);
  // Pulled up the little it gives, no gap shows under the sheet.
  assert.match(sheet, /<View pointerEvents="none" style=\{\[styles\.skirt, \{ backgroundColor: t\.surface \}\]\} \/>/);
  assert.match(sheet, /skirt: \{ position: 'absolute', left: 0, right: 0, bottom: -SWIPE_OVERPULL_PX, height: SWIPE_OVERPULL_PX \}/);
});

test('BottomSheet: the finger moves the sheet and the dimming; letting go closes through the same gate or springs back', () => {
  const sheet = read('ui/BottomSheet.tsx');
  // Straight onto the native-driven values, unless a close (the back button mid-swipe) already has the sheet.
  assert.match(sheet, /onPanResponderMove: \(_event, \{ dy \}\) => \{\n\s+if \(gate\.closing\) return;\n\s+translateY\.setValue\(dragOffset\(dy\)\);\n\s+fade\.setValue\(dragScrim\(dy, sheetHeight\.current\)\);\n\s+\},/);
  assert.match(sheet, /onPanResponderGrant: \(\) => \{ resting\.current = false; \},/);
  assert.match(sheet, /onPanResponderRelease: \(_event, \{ dy, vy \}\) => letGo\(dy, vy\),/);
  // Taken away by the system: back into place.
  assert.match(sheet, /onPanResponderTerminate: \(\) => letGo\(0, 0\),/);
  // Let go: decided by the tested rule; a close is a cancel (nothing handed over) through the one gate, so it cannot run twice and a
  // day tapped meanwhile is not handed over.
  assert.match(sheet, /const letGo = \(dy: number, vy: number\) => \{\n(\s+\/\/.*\n)*\s+if \(gate\.closing\) return;/);
  assert.match(sheet, /if \(releaseDecision\(\{ dy, vy, height: sheetHeight\.current \}\) === 'close'\) \{ leave\(undefined, \{ dy, vy \}\); return; \}/);
  assert.match(sheet, /const leave = \(after\?: \(\) => void, swipe\?: \{ dy: number; vy: number \}\) => \{\n\s+if \(!gate\.request\(after\)\) return false;\n\s+setClosing\(true\);/);
  assert.match(sheet, /const dismiss: SheetDismiss = after => leave\(after\);/);
  assert.equal((sheet.match(/gate\.request\(/g) ?? []).length, 1, 'one way into closing');
  // Back into place: a spring with no bounce, on the native driver, with the page dimming again; swipeable again once it has settled.
  assert.match(sheet, /Animated\.spring\(translateY, \{ \.\.\.SHEET_RETURN_SPRING, toValue: 0, useNativeDriver: true \}\),/);
  assert.match(sheet, /Animated\.timing\(fade, \{ toValue: 1, duration: SWIPE_RETURN_MS, easing: Easing\.out\(Easing\.quad\), useNativeDriver: true \}\),/);
  assert.match(sheet, /\]\)\.start\(\(\{ finished \}\) => \{ if \(finished\) resting\.current = true; \}\);/);
  // The handle is a real view, or a touch on its empty part would land on the sheet behind and never reach the swipe.
  assert.match(sheet, /<View collapsable=\{false\} style=\{styles\.handle\}/);
});
