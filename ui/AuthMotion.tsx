import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import { Logo } from './Brand';
import { useTokens } from './useTokens';

/**
 * Logo motion from Keystone-Partner-Design-v2.html.
 * - Launch ↔ Sign in / Become a partner: the logo glides between the two screens (850 ms forward, 760 ms back).
 * - Submitting a form: the logo glides to the centre inside a spinning ring, shows a tick (or a cross),
 *   then glides into the Today brand bar (or back to the form on failure).
 */

export type LogoSlot = 'welcome' | 'form' | 'brand';
type ViewType = React.ComponentRef<typeof View>;
type Rect = { x: number; y: number; width: number; height: number };
type Pending = { from: Rect; dir: 'forward' | 'back' } | null;

export const EASE_NATIVE = Easing.bezier(0.33, 0, 0.2, 1);
export const EASE_BACK = Easing.bezier(0.22, 0.72, 0.28, 1);
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1); // CSS ease-out
const FORWARD_MS = 850;
const BACK_MS = 760;
const MOVING = 96;

type AuthOutcome = { ok: true; commit: () => void } | { ok: false; message: string };
export type AuthRun = {
  mode: 'signin' | 'join';
  /** Does the request. Resolve with ok:true and a commit that opens the signed-in app. */
  task: () => Promise<AuthOutcome>;
  /** Shows the error on the form once the logo is on its way back. */
  onError: (message: string) => void;
};

type Ctx = {
  busy: boolean;
  hidden: Partial<Record<LogoSlot, boolean>>;
  reveal: Animated.Value;
  register: (slot: LogoSlot, view: ViewType | null) => void;
  measure: (slot: LogoSlot) => Promise<Rect | null>;
  setPending: (p: Pending) => void;
  takePending: () => Pending;
  setHidden: (slot: LogoSlot, value: boolean) => void;
  runAuth: (run: AuthRun) => void;
};

const Context = createContext<Ctx | null>(null);
export const useAuthMotion = () => {
  const value = useContext(Context);
  if (!value) throw new Error('AuthMotionProvider is required');
  return value;
};

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const play = (animation: Animated.CompositeAnimation) => new Promise<void>(resolve => animation.start(() => resolve()));
const measureView = (view: ViewType | null | undefined) => new Promise<Rect | null>(resolve => {
  if (!view) return resolve(null);
  view.measureInWindow((x, y, width, height) => resolve(width ? { x, y, width, height } : null));
});

/** True while the sign-in motion opens the app, so the stack swaps screens without its own slide. */
let instantEntry = false;
export const isInstantEntry = () => instantEntry;

let reducedMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then(value => { reducedMotion = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reducedMotion = value; });
export const motionReduced = () => reducedMotion;

type Stage = { mode: 'signin' | 'join'; state: 'working' | 'success' | 'failure' } | null;

export function AuthMotionProvider({ children }: { children: ReactNode }) {
  const t = useTokens();
  const views = useRef<Partial<Record<LogoSlot, ViewType | null>>>({});
  const pending = useRef<Pending>(null);
  const [hidden, setHiddenState] = useState<Partial<Record<LogoSlot, boolean>>>({});
  const [stage, setStage] = useState<Stage>(null);
  const reveal = useRef(new Animated.Value(1)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const decor = useRef(new Animated.Value(0)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const tick = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const register = useCallback((slot: LogoSlot, view: ViewType | null) => { views.current[slot] = view; }, []);
  const setHidden = useCallback((slot: LogoSlot, value: boolean) => setHiddenState(h => (h[slot] === value ? h : { ...h, [slot]: value })), []);
  const measure = useCallback((slot: LogoSlot) => measureView(views.current[slot]), []);

  /** Waits for a slot to mount and stop moving (the screen under the overlay may still be sliding in). */
  const settled = useCallback(async (slot: LogoSlot, timeout = 1500) => {
    const start = Date.now();
    let last: Rect | null = null;
    while (Date.now() - start < timeout) {
      const rect = await measureView(views.current[slot]);
      if (rect && last && Math.abs(rect.x - last.x) < 0.5 && Math.abs(rect.y - last.y) < 0.5) return rect;
      last = rect;
      await wait(50);
    }
    return last;
  }, []);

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
  const fade = (value: Animated.Value, toValue: number, ms: number) => Animated.timing(value, { toValue, duration: ms, easing: EASE_NATIVE, useNativeDriver: true });


  const runAuth = useCallback((run: AuthRun) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    const reduced = reducedMotion;
    const ms = reduced ? 0 : FORWARD_MS;
    void (async () => {
      const source = await measure('form');
      const request = run.task().catch((): AuthOutcome => ({ ok: false, message: '' }));
      backdrop.setValue(0); decor.setValue(0); tick.setValue(0); spin.setValue(0);
      if (source) place(source);
      setStage({ mode: run.mode, state: 'working' });
      setHidden('form', true);
      // The ring sits in the middle of the window, so the logo's target needs no measuring.
      const win = Dimensions.get('window');
      const middle: Rect = { x: win.width / 2 - MOVING / 2, y: win.height / 2 - MOVING / 2, width: MOVING, height: MOVING };
      const spinning = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true }));
      spinning.start();
      await Promise.all([
        play(glide(middle, ms)),
        play(fade(backdrop, 1, reduced ? 0 : 420)),
        play(fade(decor, 1, reduced ? 0 : 460)),
      ]);
      const [outcome] = await Promise.all([request, wait(reduced ? 100 : 850)]);
      spinning.stop();
      if (!outcome.ok) {
        setStage({ mode: run.mode, state: 'failure' });
        tick.setValue(1);
        await wait(reduced ? 0 : 280);
        run.onError(outcome.message);
        const back = (await measure('form')) ?? source;
        await Promise.all([
          back ? play(glide(back, reduced ? 0 : BACK_MS, EASE_BACK)) : Promise.resolve(),
          play(fade(backdrop, 0, reduced ? 0 : BACK_MS)),
          play(fade(decor, 0, reduced ? 0 : 360)),
        ]);
        setHidden('form', false);
        setStage(null);
        busyRef.current = false; setBusy(false);
        return;
      }
      setStage({ mode: run.mode, state: 'success' });
      // Open the app now, behind the opaque backdrop, so Today is laid out by the time the tick has shown.
      reveal.setValue(0);
      setHidden('brand', true);
      instantEntry = true;
      outcome.commit();
      setTimeout(() => { try { router.replace('/(tabs)/dashboard'); } catch { /* the auth guard navigates anyway */ } }, 0);
      const landing = settled('brand', 2000);
      if (!reduced) {
        await play(Animated.sequence([
          Animated.timing(tick, { toValue: 0.7, duration: 0, useNativeDriver: true }),
          Animated.timing(tick, { toValue: 1.05, duration: 160, easing: EASE_OUT, useNativeDriver: true }),
          Animated.timing(tick, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]));
        await wait(280);
      } else tick.setValue(1);
      pending.current = null; // the forms that just closed leave a hand-back we no longer need
      const destination = await landing;
      await Promise.all([
        destination ? play(glide(destination, ms)) : play(fade(scale, 0, reduced ? 0 : 520)),
        play(fade(backdrop, 0, ms)),
        play(fade(decor, 0, reduced ? 0 : 360)),
        play(Animated.timing(reveal, { toValue: 1, duration: reduced ? 0 : 600, easing: EASE_NATIVE, useNativeDriver: true })),
      ]);
      instantEntry = false;
      pending.current = null;
      setHidden('brand', false); setHidden('form', false);
      reveal.setValue(1);
      setStage(null);
      busyRef.current = false; setBusy(false);
    })().catch(() => {
      instantEntry = false;
      reveal.setValue(1); setHiddenState({}); setStage(null);
      busyRef.current = false; setBusy(false);
    });
  }, [backdrop, decor, measure, reveal, scale, setHidden, settled, spin, tick, tx, ty]);

  const value = useMemo<Ctx>(() => ({
    busy, hidden, reveal, register, measure, setHidden, runAuth,
    setPending: p => { pending.current = p; },
    takePending: () => { const p = pending.current; pending.current = null; return p; },
  }), [busy, hidden, reveal, register, measure, setHidden, runAuth]);

  const join = stage?.mode === 'join';
  const title = stage?.state === 'failure' ? (join ? 'Unable to create partner account' : 'Sign-in unsuccessful')
    : stage?.state === 'success' ? (join ? 'Welcome to Keystone Partner' : 'Welcome back')
    : join ? 'Creating your partner account' : 'Signing you in';
  const sub = stage?.state === 'failure' ? 'Returning to your form…'
    : stage?.state === 'success' ? (join ? 'Let’s set up your business.' : 'You’re securely signed in.')
    : join ? 'Preparing your business setup…' : 'Connecting securely to Keystone Partner…';
  const failed = stage?.state === 'failure';
  const done = stage?.state === 'success';
  const ringColor = failed ? t.danger : t.link;
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const tickScale = tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0.5, 0.5, 1, 1.05] });
  const tickOpacity = tick.interpolate({ inputRange: [0, 0.7, 1, 1.05], outputRange: [0, 0, 1, 1] });

  return (
    <Context.Provider value={value}>
      {children}
      {stage ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto" accessibilityRole="progressbar" accessibilityLiveRegion="polite" accessibilityLabel={`${title}. ${sub}`}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.foundation, opacity: backdrop }]} />
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: decor }]} pointerEvents="none">
            <View style={styles.mark}>
              <Animated.View style={[styles.ring, done || failed
                ? { borderColor: ringColor }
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
          <Animated.View pointerEvents="none" style={[styles.moving, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}>
            <Logo size={MOVING} rounded={22} />
          </Animated.View>
        </View>
      ) : null}
    </Context.Provider>
  );
}

/** A logo that the motion can start from or land on. Hidden while the moving copy stands in for it. */
export function MotionLogo({ slot, size, rounded, style }: { slot: LogoSlot; size: number; rounded: number; style?: object }) {
  const { register, hidden } = useAuthMotion();
  const ref = useRef<ViewType | null>(null);
  useEffect(() => () => register(slot, null), [register, slot]);
  return (
    <View ref={view => { ref.current = view; register(slot, view); }} collapsable={false} style={[style, { opacity: hidden[slot] ? 0 : 1 }]}>
      <Logo size={size} rounded={rounded} />
    </View>
  );
}

/**
 * Resolves false when there was nothing to play.
 * Plays the shared-logo glide on a screen that just appeared: from the rect the previous screen
 * left in `pending` to where this screen's logo sits.
 */
export function useLogoArrival(slot: LogoSlot, dir: 'forward' | 'back', fadeIn: Animated.Value, fade: { delay: number; duration: number }) {
  const { takePending, measure } = useAuthMotion();
  const offset = useRef({ x: new Animated.Value(0), y: new Animated.Value(0), s: new Animated.Value(1) }).current;
  const run = useCallback(async () => {
    const pending = takePending();
    if (!pending || pending.dir !== dir || reducedMotion) return false;
    fadeIn.setValue(0);
    let to: Rect | null = null;
    for (let i = 0; i < 10 && !to; i += 1) { to = await measure(slot); if (!to) await wait(16); }
    if (!to) { fadeIn.setValue(1); return true; }
    const from = pending.from;
    offset.x.setValue(from.x + from.width / 2 - (to.x + to.width / 2));
    offset.y.setValue(from.y + from.height / 2 - (to.y + to.height / 2));
    offset.s.setValue(from.width / to.width);
    const ms = dir === 'back' ? BACK_MS : FORWARD_MS;
    const easing = dir === 'back' ? EASE_BACK : EASE_NATIVE;
    Animated.parallel([
      Animated.timing(offset.x, { toValue: 0, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(offset.y, { toValue: 0, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(offset.s, { toValue: 1, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(fadeIn, { toValue: 1, delay: fade.delay, duration: fade.duration, easing: EASE_OUT, useNativeDriver: true }),
    ]).start();
    return true;
  }, [dir, fadeIn, fade.delay, fade.duration, measure, offset, slot, takePending]);
  return { run, style: { transform: [{ translateX: offset.x }, { translateY: offset.y }, { scale: offset.s }] } };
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
