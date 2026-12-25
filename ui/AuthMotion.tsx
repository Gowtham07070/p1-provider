import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { authStageCopy, type Headline } from '@/services/auth-flow.mjs';
import { Logo } from './Brand';
import { useTokens } from './useTokens';

/**
 * Logo motion from Keystone-Partner-Design-v2.html.
 * - Launch ↔ Sign in / Become a partner: the logo glides between the two screens (850 ms forward, 760 ms back).
 * - Submitting a form: the logo glides to the centre inside a spinning ring, shows a tick (or a cross),
 *   then glides into the Today brand bar (or back to the form on failure).
 *
 * Every flight runs in this always-mounted overlay and starts on the tap itself, so a slow screen mount
 * never delays or hides it. The provider holds no React state that its consumers read, so starting a
 * flight doesn't re-render the screens underneath.
 */

export type LogoSlot = 'welcome' | 'form' | 'brand';
type ContentScreen = 'welcome' | 'form';
type ViewType = React.ComponentRef<typeof View>;
type Rect = { x: number; y: number; width: number; height: number };

export const EASE_NATIVE = Easing.bezier(0.33, 0, 0.2, 1);
export const EASE_BACK = Easing.bezier(0.22, 0.72, 0.28, 1);
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1); // CSS ease-out
const EASE_SETTLE = Easing.bezier(0.2, 0.6, 0.2, 1);
const FORWARD_MS = 850;
const BACK_MS = 760;
const MOVING = 96;

type AuthOutcome =
  /**
   * `next` opens another screen instead of the app (for example the e-mail check for a new account). `headline` replaces the overlay's
   * success words (for example "Check your email"). `after` runs once the overlay has gone (for example a notice to show).
   */
  | { ok: true; commit: () => void; next?: Href; headline?: Headline; after?: () => void }
  /** `next` opens another screen once the form is back (for example an account that still needs its e-mailed code). */
  | { ok: false; message: string; next?: Href };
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
  contentFade: (screen: ContentScreen) => Animated.Value;
  register: (slot: LogoSlot, view: ViewType | null) => void;
  report: (slot: LogoSlot) => void;
  /** Launch → form. `subLines` is how many lines the form's subtitle takes, for the first guess at where its logo sits. */
  openForm: (navigate: () => void, subLines: number) => void;
  /** Form → Launch. */
  closeForm: (navigateBack: () => void) => void;
  runAuth: (run: AuthRun) => void;
};

const Context = createContext<Ctx | null>(null);
export const useAuthMotion = () => {
  const value = useContext(Context);
  if (!value) throw new Error('AuthMotionProvider is required');
  return value;
};

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const play = (animation: Animated.CompositeAnimation) => new Promise<boolean>(resolve => animation.start(({ finished }) => resolve(finished)));
const measureView = (view: ViewType | null | undefined) => new Promise<Rect | null>(resolve => {
  if (!view) return resolve(null);
  view.measureInWindow((x, y, width, height) => resolve(width ? { x, y, width, height } : null));
});
const near = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1;

/** True while the sign-in motion opens the app, so the stack swaps screens without its own slide. */
let instantEntry = false;
export const isInstantEntry = () => instantEntry;

let reducedMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then(value => { reducedMotion = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reducedMotion = value; });
export const motionReduced = () => reducedMotion;

type Stage = { mode: AuthRun['mode']; state: 'working' | 'success' | 'failure'; headline?: Headline } | null;

export function AuthMotionProvider({ children }: { children: ReactNode }) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const insetsRef = useRef(insets);
  insetsRef.current = insets;
  const views = useRef<Partial<Record<LogoSlot, ViewType | null>>>({});
  const rects = useRef<Partial<Record<LogoSlot, Rect>>>({});
  const waiters = useRef<Partial<Record<LogoSlot, ((rect: Rect) => void)[]>>>({});
  const values = useRef({
    slots: { welcome: new Animated.Value(1), form: new Animated.Value(1), brand: new Animated.Value(1) } as Record<LogoSlot, Animated.Value>,
    content: { welcome: new Animated.Value(1), form: new Animated.Value(1) } as Record<ContentScreen, Animated.Value>,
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
  const { slots, content, reveal, backdrop, decor, moving, tx, ty, scale, tick, spin } = values;
  const busy = useRef(false);
  const [stage, setStage] = useState<Stage>(null);
  const [flying, setFlying] = useState(false);

  const register = useCallback((slot: LogoSlot, view: ViewType | null) => { views.current[slot] = view; }, []);
  const measure = useCallback(async (slot: LogoSlot) => {
    const rect = await measureView(views.current[slot]);
    if (rect) rects.current[slot] = rect;
    return rect;
  }, []);
  /** A logo laid out: remember where, and wake anything waiting for it. */
  const report = useCallback((slot: LogoSlot) => {
    void measure(slot).then(rect => {
      if (!rect) return;
      const list = waiters.current[slot] ?? [];
      waiters.current[slot] = [];
      list.forEach(done => done(rect));
    });
  }, [measure]);
  /** The next layout of a slot, or null after `ms`. */
  const nextLayout = useCallback((slot: LogoSlot, ms: number) => new Promise<Rect | null>(resolve => {
    let done = false;
    const finish = (rect: Rect | null) => { if (!done) { done = true; resolve(rect); } };
    (waiters.current[slot] ??= []).push(finish);
    setTimeout(() => finish(null), ms);
  }), []);

  const place = (rect: Rect) => {
    tx.setValue(rect.x + rect.width / 2 - MOVING / 2);
    ty.setValue(rect.y + rect.height / 2 - MOVING / 2);
    scale.setValue(rect.width / MOVING);
  };
  const glide = (rect: Rect, ms: number, easing = EASE_NATIVE) => Animated.parallel([
    Animated.timing(tx, { toValue: rect.x + rect.width / 2 - MOVING / 2, duration: ms, easing, useNativeDriver: true }),
    Animated.timing(ty, { toValue: rect.y + rect.height / 2 - MOVING / 2, duration: ms, easing, useNativeDriver: true }),
    Animated.timing(scale, { toValue: rect.width / MOVING, duration: ms, easing, useNativeDriver: true }),
  ]);
  const fade = (value: Animated.Value, toValue: number, ms: number, easing = EASE_NATIVE, delay = 0) =>
    Animated.timing(value, { toValue, duration: ms, delay, easing, useNativeDriver: true });
  const stopGlide = () => { tx.stopAnimation(); ty.stopAnimation(); scale.stopAnimation(); };

  /** Flies the stand-in logo to `target`, moving to the real spot as soon as `real` reports it. */
  const flyTo = useCallback(async (target: Rect, ms: number, easing: typeof EASE_NATIVE, real?: Promise<Rect | null>) => {
    const started = Date.now();
    const first = play(glide(target, ms, easing));
    if (!real) { await first; return target; }
    const found = await Promise.race([real, first.then(() => null)]);
    if (found && !near(found, target)) {
      stopGlide();
      await play(glide(found, Math.max(160, ms - (Date.now() - started)), EASE_SETTLE));
      return found;
    }
    await first;
    return found ?? target;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const land = (slot: LogoSlot) => { slots[slot].setValue(1); moving.setValue(0); setFlying(false); };

  const openForm = useCallback((navigate: () => void, subLines: number) => {
    if (busy.current) return;
    const from = rects.current.welcome;
    if (reducedMotion || !from) { content.form.setValue(1); navigate(); return; }
    busy.current = true;
    // Where the form's logo will sit: navbar, large title, subtitle, then the logo row.
    const win = Dimensions.get('window');
    const guess: Rect = { x: win.width / 2 - 42, y: insetsRef.current.top + 44 + 2 + 36 + 6 + 21 * subLines + 10 + 4, width: 84, height: 84 };
    place(from);
    moving.setValue(1); setFlying(true);
    slots.welcome.setValue(0); slots.form.setValue(0);
    content.welcome.setValue(0); content.form.setValue(0);
    const real = nextLayout('form', 1200);
    navigate();
    fade(content.form, 1, 280, EASE_OUT, 500).start();
    void flyTo(guess, FORWARD_MS, EASE_NATIVE, real)
      .then(async () => { const exact = await measure('form'); if (exact && !near(exact, rects.current.form ?? exact)) await play(glide(exact, 120, EASE_SETTLE)); })
      .finally(() => { land('form'); slots.welcome.setValue(1); content.welcome.setValue(1); busy.current = false; });
  }, [flyTo, measure, nextLayout]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeForm = useCallback((navigateBack: () => void) => {
    if (busy.current) return;
    if (reducedMotion) { navigateBack(); return; }
    busy.current = true;
    void (async () => {
      const from = (await measure('form')) ?? rects.current.form;
      const to = (await measure('welcome')) ?? rects.current.welcome;
      if (!from || !to) { navigateBack(); return; }
      place(from);
      moving.setValue(1); setFlying(true);
      slots.form.setValue(0); slots.welcome.setValue(0);
      content.form.setValue(0); content.welcome.setValue(0);
      navigateBack();
      fade(content.welcome, 1, 420, EASE_OUT, 240).start();
      await play(glide(to, BACK_MS, EASE_BACK));
    })().finally(() => { land('welcome'); content.welcome.setValue(1); content.form.setValue(1); slots.form.setValue(1); busy.current = false; });
  }, [measure]); // eslint-disable-line react-hooks/exhaustive-deps

  const runAuth = useCallback((run: AuthRun) => {
    if (busy.current) return;
    busy.current = true;
    const reduced = reducedMotion;
    const ms = reduced ? 0 : FORWARD_MS;
    const request = run.task().catch((): AuthOutcome => ({ ok: false, message: '' }));
    void (async () => {
      if (run.scrollToTop) { run.scrollToTop(); await nextFrame(); }
      const source = (await measure('form')) ?? rects.current.form;
      backdrop.setValue(0); decor.setValue(0); tick.setValue(0); spin.setValue(0);
      if (source) place(source);
      moving.setValue(1);
      slots.form.setValue(0);
      setStage({ mode: run.mode, state: 'working' });
      // The ring sits in the middle of the window, so the logo's target needs no measuring.
      const win = Dimensions.get('window');
      const middle: Rect = { x: win.width / 2 - MOVING / 2, y: win.height / 2 - MOVING / 2, width: MOVING, height: MOVING };
      const spinning = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
      spinning.start(); // the design's ring spins with reduced motion too: it is the only sign of progress
      await Promise.all([play(glide(middle, ms)), play(fade(backdrop, 1, reduced ? 0 : 420)), play(fade(decor, 1, reduced ? 0 : 460))]);
      const [outcome] = await Promise.all([request, wait(reduced ? 100 : 850)]);
      spinning.stop();

      if (!outcome.ok) {
        setStage({ mode: run.mode, state: 'failure' });
        await nextFrame();
        tick.setValue(1);
        await wait(reduced ? 0 : 280);
        run.onError(outcome.message);
        const back = rects.current.form ?? source;
        await Promise.all([
          back ? play(glide(back, reduced ? 0 : BACK_MS, EASE_BACK)) : Promise.resolve(true),
          play(fade(backdrop, 0, reduced ? 0 : BACK_MS)),
          play(fade(decor, 0, reduced ? 0 : 360)),
        ]);
        slots.form.setValue(1); moving.setValue(0);
        setStage(null);
        busy.current = false;
        if (outcome.next) router.replace(outcome.next);
        return;
      }

      setStage({ mode: run.mode, state: 'success', headline: outcome.headline });
      // Open the app now, behind the opaque backdrop, so Today is laid out by the time the tick has shown.
      reveal.setValue(0);
      slots.brand.setValue(0);
      instantEntry = true;
      const landing = outcome.next ? Promise.resolve(null) : nextLayout('brand', 1500);
      outcome.commit();
      setTimeout(() => { try { router.replace(outcome.next ?? '/(tabs)/dashboard'); } catch { /* the auth guard navigates anyway */ } }, 0);
      await nextFrame();
      if (!reduced) {
        await play(Animated.sequence([
          Animated.timing(tick, { toValue: 0.7, duration: 0, useNativeDriver: true }),
          Animated.timing(tick, { toValue: 1.05, duration: 160, easing: EASE_OUT, useNativeDriver: true }),
          Animated.timing(tick, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]));
        await wait(280);
      } else { tick.setValue(1); await wait(100); }
      // The design holds the tick for 0.6 s. Today has normally laid out by now; wait a little longer at most.
      const laidOut = await Promise.race([landing, wait(400).then(() => null)]);
      // A screen that is not the app's home has no brand logo to glide into: the logo fades instead.
      const destination = outcome.next ? null : ((await measure('brand')) ?? laidOut ?? rects.current.brand ?? null);
      await Promise.all([
        destination ? play(glide(destination, ms)) : play(fade(moving, 0, reduced ? 0 : 520)),
        play(fade(backdrop, 0, ms)),
        play(fade(decor, 0, reduced ? 0 : 360)),
        play(fade(reveal, 1, reduced ? 0 : 600)),
      ]);
      instantEntry = false;
      slots.brand.setValue(1); slots.form.setValue(1); moving.setValue(0);
      reveal.setValue(1);
      setStage(null);
      busy.current = false;
      outcome.after?.();
    })().catch(() => {
      instantEntry = false;
      reveal.setValue(1); moving.setValue(0);
      (Object.keys(slots) as LogoSlot[]).forEach(slot => slots[slot].setValue(1));
      setStage(null);
      busy.current = false;
    });
  }, [measure, nextLayout]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<Ctx>(() => ({
    isBusy: () => busy.current,
    reveal,
    slotOpacity: slot => slots[slot],
    contentFade: screen => content[screen],
    register, report, openForm, closeForm, runAuth,
  }), [register, report, openForm, closeForm, runAuth]); // eslint-disable-line react-hooks/exhaustive-deps

  const { title, sub } = authStageCopy(stage);
  const failed = stage?.state === 'failure';
  const done = stage?.state === 'success';
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const tickScale = tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0.5, 0.5, 1, 1.05] });
  const tickOpacity = tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0, 0, 1, 1] });

  return (
    <Context.Provider value={value}>
      {children}
      {/* Always mounted, so a flight starts without mounting anything. */}
      <View style={StyleSheet.absoluteFill} pointerEvents={stage ? 'auto' : 'none'} accessibilityElementsHidden={!stage} importantForAccessibility={stage ? 'auto' : 'no-hide-descendants'}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.foundation, opacity: backdrop }]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: decor }]}
          accessible={!!stage} accessibilityRole="progressbar" accessibilityLiveRegion="polite" accessibilityLabel={stage ? `${title}. ${sub}` : undefined}>
          <View style={styles.mark}>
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
          <Text style={[styles.h2, { color: t.ink }]}>{title}</Text>
          <Text style={[styles.p, { color: t.secondary }]}>{sub}</Text>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.moving, { opacity: moving, transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}>
          <Logo size={MOVING} rounded={22} />
        </Animated.View>
        {/* Swallows taps while the logo flies between Launch and a form. */}
        {flying && !stage ? <View style={StyleSheet.absoluteFill} /> : null}
      </View>
    </Context.Provider>
  );
}

/** A logo that the motion can start from or land on. Hidden while the moving copy stands in for it. */
export function MotionLogo({ slot, size, rounded, style }: { slot: LogoSlot; size: number; rounded: number; style?: object }) {
  const { register, report, slotOpacity } = useAuthMotion();
  return (
    <Animated.View
      ref={(view: ViewType | null) => { register(slot, view); }}
      collapsable={false}
      onLayout={() => report(slot)}
      style={[style, { opacity: slotOpacity(slot) }]}
    >
      <Logo size={size} rounded={rounded} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mark: { position: 'absolute', left: '50%', top: '50%', width: 142, height: 142, marginLeft: -71, marginTop: -71, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderRadius: 71 },
  slot: { width: MOVING, height: MOVING },
  tick: { position: 'absolute', right: 1, bottom: 1, width: 43, height: 43, borderWidth: 3, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  h2: { position: 'absolute', top: '50%', marginTop: 89, left: 24, right: 24, fontSize: 25, lineHeight: 29, letterSpacing: -0.7, fontWeight: '700', textAlign: 'center' },
  p: { position: 'absolute', top: '50%', marginTop: 126, left: 24, right: 24, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  moving: { position: 'absolute', left: 0, top: 0, width: MOVING, height: MOVING },
});
