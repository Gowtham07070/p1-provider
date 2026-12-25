import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { isOfflineError, isOnline, subscribeOnline } from '@/services/network';
import { LinearGradient } from 'expo-linear-gradient';
import { Button } from './Button';
import { reduceMotion } from './motion';
import { Icon, type IconName } from './Icon';
import type { Tone } from './List';
import { radius, type } from './tokens';
import { useTokens } from './useTokens';

/** Small status label. Always text plus colour, never colour alone. */
export function Tag({ label, tone, icon }: { label: string; tone?: Tone | 'neutral'; icon?: IconName }) {
  const t = useTokens();
  const map = { brand: [t.tint, t.link], ok: [t.successBg, t.success], warn: [t.warningBg, t.warning], bad: [t.dangerBg, t.danger], neutral: [t.subtle, t.secondary] } as const;
  const [bg, fg] = map[tone ?? 'neutral'];
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={13} color={fg} strokeWidth={2.4} /> : null}
      <Text style={[type.caption, { color: fg, fontWeight: '600' }]}>{label}</Text>
    </View>
  );
}

const isText = (node: ReactNode): boolean =>
  typeof node === 'string' || typeof node === 'number' || (Array.isArray(node) && node.length > 0 && node.every(part => typeof part === 'string' || typeof part === 'number'));

export function Banner({ tone = 'brand', icon, title, children, action }: { tone?: Tone; /** null hides the icon. */ icon?: IconName | null; title?: string; children?: ReactNode; action?: ReactNode }) {
  const t = useTokens();
  const bg = { brand: t.infoBg, ok: t.successBg, warn: t.warningBg, bad: t.dangerBg }[tone];
  const fg = { brand: t.link, ok: t.success, warn: t.warning, bad: t.danger }[tone];
  return (
    <View accessibilityRole={tone === 'bad' ? 'alert' : undefined} style={[styles.banner, { backgroundColor: bg }]}>
      {icon === null ? null : <Icon name={icon ?? (tone === 'bad' ? 'alert' : 'info')} size={19} color={fg} />}
      <View style={{ flex: 1, gap: 2 }}>
        {title ? <Text style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{title}</Text> : null}
        {/* Plain text, including text built from several pieces ("By {time}."), gets the banner's text style; elements pass through. */}
        {isText(children) ? <Text style={[type.sub, { color: t.ink }]}>{children}</Text> : children}
        {action ? <View style={{ marginTop: 8 }}>{action}</View> : null}
      </View>
    </View>
  );
}

/** Centred state for loading results, empty lists, errors and confirmations. */
export function StateView({ icon, tone = 'brand', title, body, actionLabel, onAction, spinning, arch }: { icon: IconName; tone?: Tone; title: string; body?: string; actionLabel?: string; onAction?: () => void; spinning?: boolean; arch?: boolean }) {
  const t = useTokens();
  const bg = { brand: t.tint, ok: t.successBg, warn: t.warningBg, bad: t.dangerBg }[tone];
  const fg = { brand: t.link, ok: t.success, warn: t.warning, bad: t.danger }[tone];
  return (
    <View style={styles.state}>
      {arch ? (
        <View style={[styles.archEmpty, { backgroundColor: t.tint }]}><Icon name={icon} size={40} color={t.link} /></View>
      ) : (
        <View style={[styles.orb, { backgroundColor: bg }]}>
          {spinning ? <Spinner color={t.link} /> : null}
          <Icon name={icon} size={42} color={fg} strokeWidth={1.6} />
        </View>
      )}
      <Text accessibilityRole="header" style={[type.title, { color: t.ink, textAlign: 'center' }]}>{title}</Text>
      {body ? <Text style={[type.body, { color: t.secondary, textAlign: 'center', marginTop: 8, maxWidth: 300 }]}>{body}</Text> : null}
      {actionLabel && onAction ? <View style={{ marginTop: 24 }}><Button label={actionLabel} onPress={onAction} block={false} /></View> : null}
    </View>
  );
}

function Spinner({ color }: { color: string }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (reduce) return;
      loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    });
    return () => loop?.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={[styles.ring, { borderTopColor: color, transform: [{ rotate }] }]} />;
}

/** Shimmering placeholder that keeps the final layout so content updates in place. */
/**
 * One shared clock for every skeleton block, so the shimmer sweeps across a whole skeleton screen as one, the way the design's
 * placeholders do. It runs only while at least one block is mounted.
 */
const shimmer = new Animated.Value(0);
let shimmerUsers = 0;
let shimmerLoop: Animated.CompositeAnimation | null = null;
function useShimmer(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    shimmerUsers += 1;
    if (!shimmerLoop) {
      shimmer.setValue(0);
      shimmerLoop = Animated.loop(Animated.timing(shimmer, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
      shimmerLoop.start();
    }
    return () => {
      shimmerUsers -= 1;
      if (shimmerUsers === 0 && shimmerLoop) { shimmerLoop.stop(); shimmerLoop = null; }
    };
  }, [enabled]);
}

/**
 * A placeholder block shaped like the content that is loading, with a soft highlight sweeping across it. With Reduce motion on it is a
 * still block. Hidden from screen readers: the screen around it announces what is loading.
 */
export function Skeleton({ width = '100%', height = 14, radius: r = 8, style }: { width?: DimensionValue; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTokens();
  const still = reduceMotion();
  useShimmer(!still);
  const [w, setW] = useState(0);
  const band = Math.max(60, Math.min(160, w * 0.6));
  const highlight = t.isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.65)';
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={e => setW(e.nativeEvent.layout.width)}
      style={[{ width, height, borderRadius: r, backgroundColor: t.sunken, overflow: 'hidden' }, style]}>
      {!still && w > 0 ? (
        <Animated.View style={[StyleSheet.absoluteFill, { width: band, transform: [{ translateX: shimmer.interpolate({ inputRange: [0, 1], outputRange: [-band, w] }) }] }]}>
          <LinearGradient colors={['transparent', highlight, 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/**
 * A slim bar with a segment moving along it, for work with no known length (an upload, a security check). Used instead of a spinner.
 */
export function ProgressBar({ label }: { label?: string }) {
  const t = useTokens();
  const still = reduceMotion();
  useShimmer(!still);
  const [w, setW] = useState(0);
  const segment = Math.max(40, w * 0.35);
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} onLayout={e => setW(e.nativeEvent.layout.width)}
      style={{ height: 4, borderRadius: 2, backgroundColor: t.sunken, overflow: 'hidden', alignSelf: 'stretch' }}>
      <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: still ? '40%' : segment, borderRadius: 2, backgroundColor: t.link,
        transform: still || !w ? [] : [{ translateX: shimmer.interpolate({ inputRange: [0, 1], outputRange: [-segment, w] }) }] }} />
    </View>
  );
}

/** Whether Keystone can be reached right now (see services/network). Re-renders when that changes. */
export function useOnline() {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => { setOnline(isOnline()); return subscribeOnline(setOnline); }, []);
  return online;
}

/** The thin strip shown at the top of every page while the app is offline. One wording, everywhere. */
export function OfflineStrip({ message = "You're offline. Showing what's saved on this phone.", onRetry }: { message?: string; onRetry?: () => void }) {
  const t = useTokens();
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.offline, { backgroundColor: t.ink }]}>
      <Icon name="wifioff" size={16} color={t.foundation} />
      <Text style={[type.foot, { color: t.foundation, fontWeight: '600', flexShrink: 1 }]}>{message}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Check the connection again" hitSlop={12}
          style={({ pressed }) => [styles.offlineRetry, { borderColor: t.foundation }, pressed && { opacity: 0.6 }]}>
          <Text style={[type.foot, { color: t.foundation, fontWeight: '700' }]}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The one "you're offline" page: the same icon, words and button on every screen that could not load for lack of internet. */
export const OFFLINE_TITLE = "You're offline";
export const OFFLINE_BODY = "Check your mobile data or Wi-Fi. This page loads again by itself when you're back online.";
export function OfflineState({ onRetry }: { onRetry?: () => void }) {
  return <StateView icon="wifioff" title={OFFLINE_TITLE} body={OFFLINE_BODY} actionLabel={onRetry ? 'Try again' : undefined} onAction={onRetry} />;
}

/**
 * What a page shows when it could not load. No internet: the shared offline page, which reloads by itself once the connection is back.
 * Any other failure: "<title>" with the reason and Try again.
 */
export function LoadError({ title, error, onRetry, fallback }: { title: string; error: unknown; onRetry: () => void; /** Shown when there is no error text. */ fallback?: string }) {
  const online = useOnline();
  const offline = isOfflineError(error);
  const wasOnline = useRef(online);
  const retry = useRef(onRetry);
  retry.current = onRetry;
  useEffect(() => {
    if (online && !wasOnline.current && offline) retry.current();
    wasOnline.current = online;
  }, [online, offline]);
  if (offline) return <OfflineState onRetry={onRetry} />;
  const body = typeof error === 'string' && error ? error : error instanceof Error && error.message ? error.message : fallback;
  return <StateView icon="alert" tone="bad" title={title} body={body} actionLabel="Try again" onAction={onRetry} />;
}

const styles = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 9, borderRadius: radius.chip, alignSelf: 'flex-start' },
  banner: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, paddingHorizontal: 14, borderRadius: 14 },
  state: { alignItems: 'center', paddingTop: 28, paddingHorizontal: 8, paddingBottom: 8 },
  orb: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  ring: { position: 'absolute', top: -6, left: -6, right: -6, bottom: -6, borderRadius: 60, borderWidth: 2.5, borderColor: 'transparent' },
  archEmpty: { width: 120, height: 150, borderTopLeftRadius: 60, borderTopRightRadius: 60, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  offline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 16 },
  offlineRetry: { borderWidth: 1, borderRadius: radius.chip, paddingHorizontal: 10, paddingVertical: 3, marginLeft: 4 },
});
