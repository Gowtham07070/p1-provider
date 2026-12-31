import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { authStageCopy, type Headline } from '@/services/auth-flow.mjs';
import { copyPlacement, glideOffset, isFreshArrival, localRect, sameOffset, type GlideOffset } from '@/services/logo-motion.mjs';
import { Logo } from './Brand';
import { useTokens } from './useTokens';

/**
 * Logo motion, the same as the customer app's (user/src/components/AuthMotion.tsx), from Keystone-Partner-Design-v2.html:
 * - Launch ↔ Sign in / Become a partner: a shared logo (850 ms forward, 760 ms back). The arriving screen draws its own logo where
 *   the leaving one was and glides it into its own place, so the glide always ends exactly on the logo's real position.
 * - Submitting a form: the logo glides to the centre inside a spinning ring, shows a tick (or a cross), then glides into the Today
 *   brand bar (or back to the form on failure).
 *
 * Smoothness rules (each one fixes a visible jump):
 *  - Animated nodes (interpolations) are built once per glide with useMemo, never in render: a view handed new nodes shows its
 *    plain transform for a frame, so the logo would flash on its destination mid-glide.
 *  - A screen that a logo is arriving on starts hidden from its very first frame, and Launch is put in its start state before a
 *    Back reveals it, so the logo never shows on its own place before gliding there.
 *  - Nobody measures a logo while it glides: the measurement would include the glide's start offset.
 *  - While the next screen mounts, a copy of the logo (the bridge) holds the old position, so there is never a frame without one.
 */

export type LogoSlot = 'form' | 'brand';
type ViewType = ComponentRef<typeof View>;
type Rect = { x: number; y: number; width: number; height: number };
type Direction = 'forward' | 'back';

export const EASE_NATIVE = Easing.bezier(0.33, 0, 0.2, 1);
export const EASE_BACK = Easing.bezier(0.22, 0.72, 0.28, 1);
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1); // CSS ease-out
const FORWARD_MS = 850;
const BACK_MS = 760;
const MOVING = 96;

let reducedMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then(value => { reducedMotion = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reducedMotion = value; });
export const motionReduced = () => reducedMotion;

export const measure = (view: ViewType | null | undefined) => new Promise<Rect | null>(resolve => {
  if (!view) return resolve(null);
  view.measureInWindow((x, y, width, height) => resolve(width && height ? { x, y, width, height } : null));
});
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const play = (animation: Animated.CompositeAnimation) => new Promise<boolean>(resolve => animation.start(({ finished }) => resolve(finished)));
/**
 * Resolves once the keyboard has closed (or after `ms`), two frames after it went, when the window has grown back. On Android the
 * whole app is shorter while the keyboard is up (the root makes room for it, services/keyboard-policy.mjs): measured then, the centre
 * would sit too high and the logo would stop above the ring. iOS makes room inside each screen, so nothing there needs to wait.
 */
export const keyboardClosed = (ms: number) => new Promise<void>(resolve => {
  if (Platform.OS !== 'android' || !Keyboard.isVisible()) return resolve();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true; sub.remove(); clearTimeout(timer);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  };
  const sub = Keyboard.addListener('keyboardDidHide', finish);
  const timer = setTimeout(finish, ms);
});

/**
 * Measures until two readings a frame apart agree, at most `frames` frames: a scroll to the top, or the window growing back after the
 * keyboard, settles over a few frames on a slow phone, and a logo measured mid-way would start its glide from the wrong place.
 */
export async function settledRect(read: () => Promise<Rect | null>, frames = 12): Promise<Rect | null> {
  let last = await read();
  for (let i = 0; i < frames; i++) {
    await nextFrame();
    const now = await read();
    if (now && last && Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5 && Math.abs(now.width - last.width) < 0.5) return now;
    last = now ?? last;
  }
  return last;
}

/* ---------- Shared logo between Launch and the auth forms ---------- */

let pending: { rect: Rect; direction: Direction; at: number } | null = null;
let showBridge: ((rect: Rect | null) => void) | null = null;
// Launch stays mounted under the forms. Going back, it is told before the navigation, so the first frame it shows in already has its
// logo where the form's logo was (and its words hidden), never its logo resting in the middle.
const returning = new Map<Direction, (rect: Rect) => void>();
/**
 * Called by the screen that is leaving, with its logo's on-screen rectangle. Navigate on the next frame (`requestAnimationFrame`),
 * once the bridge copy is drawn over the leaving logo.
 */
export function rememberLogo(rect: Rect | null, direction: Direction) {
  pending = rect ? { rect, direction, at: Date.now() } : null;
  if (!rect || reducedMotion) return;
  showBridge?.(rect);
  returning.get(direction)?.(rect);
}
const arrivalPending = (direction: Direction) => isFreshArrival(pending, direction, Date.now(), reducedMotion);
function takeLogo(direction: Direction) {
  const p = pending; pending = null;
  return p && isFreshArrival(p, direction, Date.now(), reducedMotion) ? p.rect : null;
}
const clearBridge = () => showBridge?.(null);

/**
 * The logo on the screen that is arriving. It starts exactly where the previous screen's logo was and glides into its own place.
 * `reveal` fades the rest of the screen in afterwards.
 */
export function useArrivingLogo(direction: Direction) {
  const ref = useRef<ViewType>(null);
  // Mounted by the press that remembered the logo: hidden (logo, and through `reveal` the rest of the screen) from the first frame.
  const [arriving] = useState(() => arrivalPending(direction));
  const [progress] = useState(() => new Animated.Value(arriving ? 0 : 1));
  const [reveal] = useState(() => new Animated.Value(arriving ? 0 : 1));
  const [from, setFrom] = useState<GlideOffset | null>(null);
  const [waiting, setWaiting] = useState(arriving);
  const fromRef = useRef<GlideOffset | null>(null);
  const busy = useRef(false);
  const own = useRef<Rect | null>(null);
  // The layout changed during a glide: measure again once it ends.
  const stale = useRef(false);
  const settledWaiters = useRef<(() => void)[]>([]);

  const rest = useCallback(() => { clearBridge(); progress.setValue(1); reveal.setValue(1); setWaiting(false); }, [progress, reveal]);
  /** Draws the logo at `source` (an offset from its own place `to`). The same offset keeps the same animated nodes. */
  const startAt = useCallback((source: Rect, to: Rect) => {
    const next = glideOffset(source, to);
    progress.setValue(0);
    if (!sameOffset(fromRef.current, next)) { fromRef.current = next; setFrom(next); }
  }, [progress]);
  const settle = useCallback(() => {
    busy.current = false;
    fromRef.current = null; setFrom(null);
    // A frame later the plain transform is committed, so a measurement is the logo's own place again.
    requestAnimationFrame(() => {
      const release = () => settledWaiters.current.splice(0).forEach(done => done());
      if (!stale.current) return release();
      stale.current = false;
      void measure(ref.current).then(r => { if (r) own.current = r; release(); });
    });
  }, []);
  const glide = useCallback(() => {
    setWaiting(false);
    const back = direction === 'back';
    // The logo shows on the bridge's spot first; a frame later the bridge goes and the glide starts, together.
    requestAnimationFrame(() => {
      clearBridge();
      Animated.parallel([
        Animated.timing(progress, { toValue: 1, duration: back ? BACK_MS : FORWARD_MS, easing: back ? EASE_BACK : EASE_NATIVE, useNativeDriver: true }),
        Animated.timing(reveal, { toValue: 1, delay: back ? 240 : 500, duration: back ? 420 : 280, easing: EASE_OUT, useNativeDriver: true }),
      ]).start(settle);
    });
  }, [direction, progress, reveal, settle]);

  const play = useCallback(async () => {
    if (busy.current) return false;
    const source = takeLogo(direction);
    if (!source) { rest(); return false; }
    busy.current = true;
    reveal.setValue(0);
    const to = own.current ?? await measure(ref.current);
    if (!to) { rest(); settle(); return false; }
    own.current = to;
    startAt(source, to);
    glide();
    return true;
  }, [direction, glide, rest, reveal, settle, startAt]);

  // Going back to a mounted Launch: take the start state now, while the form still covers it.
  const prepare = useCallback((source: Rect) => {
    if (busy.current) return;
    reveal.setValue(0);
    const to = own.current;
    if (to) { startAt(source, to); setWaiting(false); } else setWaiting(true);
  }, [reveal, startAt]);
  useEffect(() => {
    if (direction !== 'back') return;
    returning.set(direction, prepare);
    return () => { if (returning.get(direction) === prepare) returning.delete(direction); };
  }, [direction, prepare]);

  const onLayout = useCallback(() => {
    if (busy.current) { stale.current = true; return; }
    void measure(ref.current).then(r => {
      if (busy.current) { stale.current = true; return; }
      own.current = r;
      if (direction === 'forward') void play();
    });
  }, [direction, play]);
  const transform = useMemo(() => from ? [
    { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from.dx, 0] }) },
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [from.dy, 0] }) },
    { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [from.scale, 1] }) },
  ] : [], [from, progress]);
  const style = useMemo(() => ({ opacity: waiting ? 0 : 1, transform }), [transform, waiting]);
  /** The logo's own place on screen, after any glide in progress has ended. */
  const measureNow = useCallback(async () => {
    if (busy.current) await new Promise<void>(done => settledWaiters.current.push(done));
    return measure(ref.current);
  }, []);
  return { ref, onLayout, style, reveal, play, arriving, measureNow };
}

/* ---------- Sign-in progress overlay ---------- */

type AuthOutcome =
  /**
   * `next` opens another screen instead of the app (for example the e-mail check for a new account). `headline` replaces the overlay's
   * success words (for example "Check your email"). `after` runs once the overlay has gone (for example a notice to show).
   */
  | { ok: true; commit: () => void; next?: Href; headline?: Headline; after?: () => void }
  /**
   * `next` opens another screen instead of going back to the form (for example an account that still needs its e-mailed code): it opens
   * under the overlay and the logo lands on its logo. `headline` replaces the overlay's failure words for it.
   */
  | { ok: false; message: string; next?: Href; headline?: Headline };
export type AuthRun = {
  /** signin: Sign in. join: Become a partner. verify: the e-mailed code. */
  mode: 'signin' | 'join' | 'verify';
  /** Does the request. Resolve with ok:true and a commit that opens the signed-in app. */
  task: () => Promise<AuthOutcome>;
  /** Shows the error on the form as the logo starts back. */
  onError: (message: string) => void;
  /** Scrolls the form to the top first, as the design does, so the logo leaves from its resting place. */
  scrollToTop?: () => void;
};

type Ctx = {
  isBusy: () => boolean;
  reveal: Animated.Value;
  slotOpacity: (slot: LogoSlot) => Animated.Value;
  register: (slot: LogoSlot, view: ViewType) => void;
  unregister: (slot: LogoSlot, view: ViewType | null) => void;
  report: (slot: LogoSlot) => void;
  runAuth: (run: AuthRun) => void;
};

const Context = createContext<Ctx | null>(null);
export const useAuthMotion = () => {
  const value = useContext(Context);
  if (!value) throw new Error('AuthMotionProvider is required');
  return value;
};

/** True while the sign-in motion opens the app, so the stack swaps screens without its own slide. */
let instantEntry = false;
export const isInstantEntry = () => instantEntry;
let runActive = false;
/** True while the sign-in progress overlay covers the screen (the forms ignore Back meanwhile). */
export const authMotionRunning = () => runActive;

type Stage = { mode: AuthRun['mode']; state: 'working' | 'success' | 'failure'; headline?: Headline } | null;

export function AuthMotionProvider({ children }: { children: ReactNode }) {
  const t = useTokens();
  const views = useRef<Partial<Record<LogoSlot, ViewType | null>>>({});
  const rects = useRef<Partial<Record<LogoSlot, Rect>>>({});
  const waiters = useRef<Partial<Record<LogoSlot, ((rect: Rect) => void)[]>>>({});
  const values = useRef({
    slots: { form: new Animated.Value(1), brand: new Animated.Value(1) } as Record<LogoSlot, Animated.Value>,
    reveal: new Animated.Value(1),
    backdrop: new Animated.Value(0),
    decor: new Animated.Value(0),
    moving: new Animated.Value(0),
    tx: new Animated.Value(0),
    ty: new Animated.Value(0),
    scale: new Animated.Value(1),
    tick: new Animated.Value(0),
    spin: new Animated.Value(0),
  }).current;
  const { slots, reveal, backdrop, decor, moving, tx, ty, scale, tick, spin } = values;
  const [stage, setStage] = useState<Stage>(null);
  // Where the ring sits, in this view's coordinates, fixed when a run starts: a keyboard opening underneath (the code step focuses its
  // boxes) shrinks the window on Android, and a ring placed at 50% would jump up away from the logo.
  const [center, setCenter] = useState<{ x: number; y: number } | null>(null);
  // Where this view's top-left corner is on screen: the copies are drawn in its coordinates, measurements are on screen.
  const rootRef = useRef<ViewType>(null);
  const origin = useRef({ x: 0, y: 0 });
  const measureOrigin = useCallback(() => { void measure(rootRef.current).then(r => { if (r) origin.current = { x: r.x, y: r.y }; }); }, []);
  const [bridge, setBridge] = useState<Rect | null>(null);
  useEffect(() => { showBridge = rect => setBridge(rect ? localRect(rect, origin.current) : null); return () => { showBridge = null; }; }, []);
  useEffect(() => { if (!bridge) return; const timer = setTimeout(() => setBridge(null), 1000); return () => clearTimeout(timer); }, [bridge]);

  const register = useCallback((slot: LogoSlot, view: ViewType) => { views.current[slot] = view; }, []);
  // Only the view that registered clears its slot: a form swapped for another (Sign in → Become a partner) unmounts after the new one mounts.
  const unregister = useCallback((slot: LogoSlot, view: ViewType | null) => { if (views.current[slot] === view) views.current[slot] = null; }, []);
  const measureSlot = useCallback(async (slot: LogoSlot) => {
    const rect = await measure(views.current[slot]);
    if (rect) rects.current[slot] = rect;
    return rect;
  }, []);
  /** A logo laid out: remember where, and wake anything waiting for it. */
  const report = useCallback((slot: LogoSlot) => {
    void measureSlot(slot).then(rect => {
      if (!rect) return;
      const list = waiters.current[slot] ?? [];
      waiters.current[slot] = [];
      list.forEach(done => done(rect));
    });
  }, [measureSlot]);
  /** The next layout of a slot, or null after `ms`. */
  const nextLayout = useCallback((slot: LogoSlot, ms: number) => new Promise<Rect | null>(resolve => {
    let done = false;
    const finish = (rect: Rect | null) => { if (!done) { done = true; resolve(rect); } };
    (waiters.current[slot] ??= []).push(finish);
    setTimeout(() => finish(null), ms);
  }), []);

  const place = (rect: Rect) => {
    const at = copyPlacement(rect, origin.current, MOVING);
    tx.setValue(at.x); ty.setValue(at.y); scale.setValue(at.scale);
  };
  const glideTo = (rect: Rect, ms: number, easing = EASE_NATIVE) => {
    const at = copyPlacement(rect, origin.current, MOVING);
    return Animated.parallel([
      Animated.timing(tx, { toValue: at.x, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(ty, { toValue: at.y, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(scale, { toValue: at.scale, duration: ms, easing, useNativeDriver: true }),
    ]);
  };
  const fade = (value: Animated.Value, toValue: number, ms: number, easing = EASE_NATIVE, delay = 0) =>
    Animated.timing(value, { toValue, duration: ms, delay, easing, useNativeDriver: true });

  const runAuth = useCallback((run: AuthRun) => {
    if (runActive) return;
    runActive = true;
    const reduced = reducedMotion;
    const ms = reduced ? 0 : FORWARD_MS;
    // Start the request straight away; the animation never delays it.
    const request = run.task().catch((): AuthOutcome => ({ ok: false, message: '' }));
    let spinning: Animated.CompositeAnimation | null = null;
    // The overlay takes every touch from the tap on: nothing underneath can be pressed (or swiped away) while it runs. Still invisible here.
    backdrop.setValue(0); decor.setValue(0); tick.setValue(0); spin.setValue(0); moving.setValue(0);
    setStage({ mode: run.mode, state: 'working' });
    /**
     * Opens `next` (the code step) behind the opaque backdrop and lands the logo on that screen's own logo, as a sign-in lands on Today's
     * brand bar. A screen without one: the logo fades out with the overlay.
     */
    const openNext = async (next: Href, beforeFade?: () => Promise<void>) => {
      const landed = nextLayout('form', 1500);
      try { router.replace(next); } catch { /* the stack may already be moving on */ }
      if (beforeFade) await beforeFade();
      const laidOut = await Promise.race([landed, wait(reduced ? 300 : 700).then(() => null)]);
      return laidOut ? ((await measureSlot('form')) ?? laidOut) : null;
    };
    void (async () => {
      // The form was sent with the keyboard up: measure once it has closed, so the centre and the form's logo are where they will stay.
      await keyboardClosed(1200);
      if (run.scrollToTop) { run.scrollToTop(); await nextFrame(); }
      // The form's logo once the scroll and the window have settled, then the overlay's own frame (the window has its full height again).
      const source = (await settledRect(() => measureSlot('form'))) ?? rects.current.form;
      const root = await measure(rootRef.current);
      if (root) { origin.current = { x: root.x, y: root.y }; setCenter({ x: root.width / 2, y: root.height / 2 }); }
      if (source) place(source);
      moving.setValue(1);
      // One frame with the copy drawn over the form's logo before that one hides, so there is never a frame without a logo.
      await nextFrame();
      slots.form.setValue(0);
      const win = Dimensions.get('window');
      const middle: Rect = root
        ? { x: root.x + root.width / 2 - MOVING / 2, y: root.y + root.height / 2 - MOVING / 2, width: MOVING, height: MOVING }
        : { x: win.width / 2 - MOVING / 2, y: win.height / 2 - MOVING / 2, width: MOVING, height: MOVING };
      spinning = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
      spinning.start(); // the design's ring spins with reduced motion too: it is the only sign of progress
      await Promise.all([play(glideTo(middle, ms)), play(fade(backdrop, 1, reduced ? 0 : 420)), play(fade(decor, 1, reduced ? 0 : 460))]);
      const [outcome] = await Promise.all([request, wait(reduced ? 100 : 850)]);
      spinning.stop();

      const showTick = async () => {
        await nextFrame();
        if (!reduced) {
          await play(Animated.sequence([
            Animated.timing(tick, { toValue: 0.7, duration: 0, useNativeDriver: true }),
            Animated.timing(tick, { toValue: 1.05, duration: 160, easing: EASE_OUT, useNativeDriver: true }),
            Animated.timing(tick, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          ]));
          await wait(280);
        } else { tick.setValue(1); await wait(100); }
      };
      if (!outcome.ok && outcome.next) {
        // Another screen instead of the form (the password was right, but the account still waits for its code): say where it goes, open
        // it under the overlay and land on its logo, as the customer app opens its code step, rather than gliding back to a form that is
        // about to be replaced.
        setStage({ mode: run.mode, state: 'success', headline: outcome.headline });
        const target = await openNext(outcome.next, showTick);
        await Promise.all([
          target ? play(glideTo(target, ms)) : play(fade(moving, 0, reduced ? 0 : 520)),
          play(fade(backdrop, 0, ms)),
          play(fade(decor, 0, reduced ? 0 : 360)),
        ]);
        slots.form.setValue(1); moving.setValue(0);
        setStage(null);
        runActive = false;
        return;
      }
      if (!outcome.ok) {
        setStage({ mode: run.mode, state: 'failure' });
        await nextFrame();
        tick.setValue(1);
        await wait(reduced ? 0 : 280);
        run.onError(outcome.message);
        // Back to where the form's logo is now (the keyboard has closed since the tap), not where it was.
        const back = (await settledRect(() => measureSlot('form'))) ?? rects.current.form ?? source;
        await Promise.all([
          back ? play(glideTo(back, reduced ? 0 : BACK_MS, EASE_BACK)) : Promise.resolve(true),
          play(fade(backdrop, 0, reduced ? 0 : BACK_MS)),
          play(fade(decor, 0, reduced ? 0 : 360)),
        ]);
        slots.form.setValue(1); moving.setValue(0);
        setStage(null);
        runActive = false;
        return;
      }

      setStage({ mode: run.mode, state: 'success', headline: outcome.headline });
      let destination: Rect | null;
      if (outcome.next) {
        // A new account goes on to its code: that screen opens behind the backdrop while the tick shows, and the logo lands on its logo.
        outcome.commit();
        destination = await openNext(outcome.next, showTick);
      } else {
        // Open the app now, behind the opaque backdrop, so Today is laid out by the time the tick has shown.
        reveal.setValue(0);
        slots.brand.setValue(0);
        instantEntry = true;
        const landing = nextLayout('brand', 1500);
        outcome.commit();
        setTimeout(() => { try { router.replace('/(tabs)/dashboard'); } catch { /* the auth guard navigates anyway */ } }, 0);
        await showTick();
        // The design holds the tick for 0.6 s. Today has normally laid out by now; wait a little longer at most.
        const laidOut = await Promise.race([landing, wait(400).then(() => null)]);
        destination = (await measureSlot('brand')) ?? laidOut ?? rects.current.brand ?? null;
      }
      await Promise.all([
        destination ? play(glideTo(destination, ms)) : play(fade(moving, 0, reduced ? 0 : 520)),
        play(fade(backdrop, 0, ms)),
        play(fade(decor, 0, reduced ? 0 : 360)),
        // Today fades in a moment after the logo starts for its brand bar, as on the customer app's Home.
        play(fade(reveal, 1, reduced ? 0 : 600, EASE_NATIVE, reduced ? 0 : 180)),
      ]);
      instantEntry = false;
      slots.brand.setValue(1); slots.form.setValue(1); moving.setValue(0);
      reveal.setValue(1);
      setStage(null);
      runActive = false;
      outcome.after?.();
    })().catch(() => {
      // Whatever went wrong, leave a usable screen: nothing of the overlay stays drawn over the app.
      spinning?.stop(); spin.stopAnimation();
      instantEntry = false;
      backdrop.setValue(0); decor.setValue(0); tick.setValue(0);
      reveal.setValue(1); moving.setValue(0);
      (Object.keys(slots) as LogoSlot[]).forEach(slot => slots[slot].setValue(1));
      setStage(null);
      runActive = false;
    });
  }, [measureSlot, nextLayout]); // eslint-disable-line react-hooks/exhaustive-deps

  // A stable value: a new object here would re-render the forms in the middle of their logo glide.
  const value = useMemo<Ctx>(() => ({
    isBusy: authMotionRunning,
    reveal,
    slotOpacity: slot => slots[slot],
    register, unregister, report, runAuth,
  }), [register, unregister, report, runAuth]); // eslint-disable-line react-hooks/exhaustive-deps

  const { title, sub } = authStageCopy(stage);
  const failed = stage?.state === 'failure';
  const done = stage?.state === 'success';
  // Built once (see the smoothness rules at the top): a new node per render would reset the ring and the tick for a frame.
  const rotate = useMemo(() => spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }), [spin]);
  const tickScale = useMemo(() => tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0.5, 0.5, 1, 1.05] }), [tick]);
  const tickOpacity = useMemo(() => tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0, 0, 1, 1] }), [tick]);
  const movingLogo = useMemo(() => ({ opacity: moving, transform: [{ translateX: tx }, { translateY: ty }, { scale }] }), [moving, scale, tx, ty]);

  return (
    <Context.Provider value={value}>
      <View ref={rootRef} collapsable={false} onLayout={measureOrigin} style={styles.root}>
        {children}
        {bridge ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: bridge.x, top: bridge.y, width: bridge.width, height: bridge.height }}>
            <Logo size={bridge.width} rounded={bridge.width >= 100 ? 26 : 20} />
          </View>
        ) : null}
        {/* Always mounted, so a sign-in starts without mounting anything. */}
        <View style={StyleSheet.absoluteFill} pointerEvents={stage ? 'auto' : 'none'} accessibilityElementsHidden={!stage} importantForAccessibility={stage ? 'auto' : 'no-hide-descendants'}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.foundation, opacity: backdrop }]} />
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: decor }]}
            accessible={!!stage} accessibilityRole="progressbar" accessibilityLiveRegion="polite" accessibilityLabel={stage ? `${title}. ${sub}` : undefined}>
            <View style={[styles.mark, center ? { left: center.x - 71, top: center.y - 71, marginLeft: 0, marginTop: 0 } : null]}>
              <Animated.View style={[styles.ring, done || failed
                ? { borderColor: failed ? t.danger : t.link }
                : { borderColor: t.separator, borderTopColor: t.link, borderRightColor: t.link, transform: [{ rotate }] }]} />
              <View style={styles.slot} />
              <Animated.View style={[styles.tick, { backgroundColor: failed ? t.danger : t.link, borderColor: t.foundation, opacity: tickOpacity, transform: [{ scale: tickScale }] }]}>
                <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round">
                  {failed ? <Path d="M7 7l10 10M17 7L7 17" /> : <Path d="M5 12.5l4.5 4.5L19 7.5" />}
                </Svg>
              </Animated.View>
            </View>
            <Text style={[styles.h2, { color: t.ink }, center ? { top: center.y, marginTop: 89 } : null]}>{title}</Text>
            <Text style={[styles.p, { color: t.secondary }, center ? { top: center.y, marginTop: 126 } : null]}>{sub}</Text>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.moving, movingLogo]}>
            <Logo size={MOVING} rounded={22} />
          </Animated.View>
        </View>
      </View>
    </Context.Provider>
  );
}

/** A logo the sign-in motion starts from (the form's) or lands on (Today's brand bar). Hidden while the moving copy stands in for it. */
export function MotionLogo({ slot, size, rounded, style }: { slot: LogoSlot; size: number; rounded: number; style?: object }) {
  const { register, unregister, report, slotOpacity } = useAuthMotion();
  const own = useRef<ViewType | null>(null);
  const attach = useCallback((view: ViewType | null) => {
    if (view) { own.current = view; register(slot, view); } else { unregister(slot, own.current); own.current = null; }
  }, [register, slot, unregister]);
  return (
    <Animated.View ref={attach} collapsable={false} onLayout={() => report(slot)} style={[style, { opacity: slotOpacity(slot) }]}>
      <Logo size={size} rounded={rounded} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  mark: { position: 'absolute', left: '50%', top: '50%', width: 142, height: 142, marginLeft: -71, marginTop: -71, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderRadius: 71 },
  slot: { width: MOVING, height: MOVING },
  tick: { position: 'absolute', right: 1, bottom: 1, width: 43, height: 43, borderWidth: 3, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  h2: { position: 'absolute', top: '50%', marginTop: 89, left: 24, right: 24, fontSize: 25, lineHeight: 29, letterSpacing: -0.7, fontWeight: '700', textAlign: 'center' },
  p: { position: 'absolute', top: '50%', marginTop: 126, left: 24, right: 24, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  moving: { position: 'absolute', left: 0, top: 0, width: MOVING, height: MOVING },
});
