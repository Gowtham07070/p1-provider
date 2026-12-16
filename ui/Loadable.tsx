import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';
import { gateStep, type LoadPhase } from './loadGate';
import { reduceMotion } from './motion';

/** Below this, a load shows no skeleton at all: a flash of placeholders reads as flicker, not as loading. */
export const SKELETON_DELAY_MS = 200;
/** Once a skeleton is on screen it stays at least this long, so it never blinks. */
export const SKELETON_MIN_MS = 500;
/** How long content takes to fade in when it arrives. */
export const CONTENT_FADE_MS = 220;

export type { LoadPhase } from './loadGate';

/**
 * Turns "is it loading?" into what to show: nothing for the first moment ('waiting'), then the skeleton, held for a minimum time once
 * shown, then the content (see gateStep for the rules). A load that finishes quickly never shows a skeleton.
 */
export function useLoadGate(loading: boolean, delay = SKELETON_DELAY_MS, minimum = SKELETON_MIN_MS): LoadPhase {
  const [phase, setPhase] = useState<LoadPhase>(loading ? 'waiting' : 'content');
  const shownAt = useRef<number | null>(null);
  useEffect(() => {
    const step = gateStep(loading, phase, shownAt.current, Date.now(), delay, minimum);
    if (step.phase !== phase) { if (step.phase !== 'skeleton') shownAt.current = null; setPhase(step.phase); return; }
    if (!step.after) return;
    const { ms, phase: next } = step.after;
    const timer = setTimeout(() => { if (next === 'skeleton') shownAt.current = Date.now(); setPhase(next); }, ms);
    return () => clearTimeout(timer);
  }, [loading, phase, delay, minimum]);
  return phase;
}

/** Fades its children in once, when it mounts. Instant with Reduce motion on. */
export function FadeIn({ children, duration = CONTENT_FADE_MS, delay = 0, style }: { children: ReactNode; duration?: number; delay?: number; style?: StyleProp<ViewStyle> }) {
  const opacity = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion()) return;
    Animated.timing(opacity, { toValue: 1, duration, delay, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [opacity, duration, delay]);
  return <Animated.View style={[{ opacity }, style]}>{children}</Animated.View>;
}

/**
 * A section that loads: shows `skeleton` only if loading takes a noticeable time, keeps it long enough not to blink, then fades the
 * content in. `children` is a function so the content is only built once its data exists.
 */
export function Loadable({ loading, skeleton, children }: { loading: boolean; skeleton: ReactNode; children: () => ReactNode }) {
  const phase = useLoadGate(loading);
  if (phase === 'waiting') return null;
  if (phase === 'skeleton') return <FadeIn duration={160}>{skeleton}</FadeIn>;
  return <FadeIn>{children()}</FadeIn>;
}
