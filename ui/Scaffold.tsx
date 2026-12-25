import { router, useScrollToTop } from 'expo-router';
import { useRef, type ReactNode } from 'react';
import { Animated, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { MotionLogo, useAuthMotion } from './AuthMotion';
import { Icon, type IconName } from './Icon';
import { footerBottomPadding, keyboardBehavior, useKeyboardVisible } from './keyboard';
import { shadow, type } from './tokens';
import { useTokens } from './useTokens';

export function IconButton({ icon, label, onPress, filled }: { icon: IconName; label: string; onPress?: () => void; filled?: boolean }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.iconBtn, filled && { backgroundColor: t.surface, borderWidth: 1, borderColor: t.separator, boxShadow: shadow(t.elevCard) }, pressed && { backgroundColor: t.press }]}>
      <Icon name={icon} size={22} color={t.link} />
    </Pressable>
  );
}

/**
 * Headers from the v2 design. Put header actions (the notification bell, buttons) in `right`. A brand header with `onPress` makes the
 * logo and business name one tappable area (Today opens the partner's profile with it).
 */
export type Header =
  | { kind: 'brand'; title: string; sub?: string; right?: ReactNode; onPress?: () => void; pressLabel?: string }
  | { kind: 'root'; title: string; sub?: string; right?: ReactNode; /** A strip under the subtitle, such as stat pills. */ summary?: ReactNode; icon?: IconName }
  | { kind: 'back'; backLabel: string; onBack?: () => void; title?: string; sub?: string; right?: ReactNode }
  | { kind: 'none' };

type ScreenProps = {
  header: Header;
  children: ReactNode;
  footer?: ReactNode;
  /** Tab screens sit above the tab bar, so the footer needs no home-indicator padding. */
  tabs?: boolean;
  scroll?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  contentGap?: number;
  /** Fades the header, back bar and footer in (used by the sign-in logo glide). */
  chromeOpacity?: Animated.Value;
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
};

export function Screen({ header, children, footer, tabs, scroll = true, refreshControl, contentGap, chromeOpacity, scrollRef }: ScreenProps) {
  const t = useTokens();
  const { reveal } = useAuthMotion();
  const chrome = chromeOpacity ? { opacity: chromeOpacity } : null;
  const revealed = header.kind === 'brand' ? { opacity: reveal } : null;
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // On a tab screen, tapping its tab again scrolls back to the top.
  const ownScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const listRef = scrollRef ?? ownScrollRef;
  useScrollToTop(listRef as React.RefObject<React.ComponentRef<typeof ScrollView>>);
  const body = scroll ? (
    <ScrollView
      ref={listRef}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28, gap: contentGap }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : <View style={{ flex: 1, paddingHorizontal: 20 }}>{children}</View>;

  return (
    <View style={{ flex: 1, backgroundColor: t.foundation, paddingTop: insets.top }}>
      {/* A faint wash fading down from the top, behind the header: mint in light mode, a teal glow in dark mode. */}
      <LinearGradient pointerEvents="none" colors={t.pageWash} style={[styles.wash, { height: insets.top + 240 }]} />
      {header.kind === 'brand' ? (
        <View style={styles.brandbar}>
          <Pressable onPress={header.onPress} disabled={!header.onPress} accessibilityRole={header.onPress ? 'button' : undefined}
            accessibilityLabel={header.onPress ? (header.pressLabel ?? [header.title, header.sub].filter(Boolean).join(', ')) : undefined}
            style={({ pressed }) => [styles.brandPress, pressed && header.onPress ? { opacity: 0.6 } : null]}>
            <MotionLogo slot="brand" size={40} rounded={10} />
            <Animated.View style={[{ flex: 1, minWidth: 0 }, revealed]}>
              <Text style={[styles.wordmark, { color: t.ink }]}>{header.title}</Text>
              {header.sub ? <Text numberOfLines={1} style={[type.foot, { color: t.secondary, marginTop: 3 }]}>{header.sub}</Text> : null}
            </Animated.View>
          </Pressable>
          <Animated.View style={[styles.right, revealed]}>{header.right}</Animated.View>
        </View>
      ) : header.kind === 'root' ? (
        <RootHeader title={header.title} sub={header.sub} right={header.right} summary={header.summary} icon={header.icon} />
      ) : header.kind === 'back' ? (
        <Animated.View style={chrome}>
          <View style={styles.navbar}>
            <Pressable onPress={header.onBack ?? goBack} accessibilityRole="button" accessibilityLabel={header.backLabel === 'Back' ? 'Back' : `Back to ${header.backLabel}`} style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}>
              <Icon name="back" size={24} color={t.link} strokeWidth={2.2} />
              <Text style={{ fontSize: 17, color: t.link }}>{header.backLabel}</Text>
            </Pressable>
            <View style={styles.right}>{header.right}</View>
          </View>
          {header.title ? (
            <View style={styles.large}>
              <Text accessibilityRole="header" style={[type.largeTitle, { color: t.ink }]}>{header.title}</Text>
              {header.sub ? <Text style={[type.body, { fontSize: 15, lineHeight: 21, color: t.secondary, marginTop: 6 }]}>{header.sub}</Text> : null}
            </View>
          ) : null}
        </Animated.View>
      ) : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={keyboardBehavior('screen')}>
        <Animated.View style={[{ flex: 1 }, revealed]}>{body}</Animated.View>
        {footer ? (
          <Animated.View style={[styles.actionbar, { borderTopColor: t.separator, backgroundColor: t.foundation, paddingBottom: tabs ? 12 : footerBottomPadding({ platform: Platform.OS, keyboardVisible, safeBottom: insets.bottom, minimum: 34, compact: 12 }) }, chrome]}>
            {footer}
          </Animated.View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/**
 * The large-title header every tab except Today uses (Today has the brand bar). Screen draws it for `kind: 'root'`; exported for any
 * screen that has to draw its own page, so all tabs keep exactly one header.
 */
export function RootHeader({ title, sub, right, summary, icon }: { title: string; sub?: string; right?: ReactNode; summary?: ReactNode; icon?: IconName }) {
  const t = useTokens();
  return (
    <View style={styles.largeRoot}>
      <View style={styles.ltRow}>
        <View style={styles.titleRow}>
          {icon ? (
            <LinearGradient colors={t.buttonFace} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.titleTile, { boxShadow: shadow(t.elevTile) }]}>
              <Icon name={icon} size={21} color={t.onAction} strokeWidth={2} />
            </LinearGradient>
          ) : null}
          <Text accessibilityRole="header" numberOfLines={1} style={[type.largeTitle, { color: t.ink, flexShrink: 1 }]}>{title}</Text>
        </View>
        <View style={styles.right}>{right}</View>
      </View>
      {sub ? <Text numberOfLines={1} style={[type.body, { fontSize: 15, lineHeight: 21, color: t.secondary, marginTop: 6 }]}>{sub}</Text> : null}
      {summary ? <View style={{ marginTop: 12 }}>{summary}</View> : null}
    </View>
  );
}

export function SectionHeading({ title, actionLabel, onAction, trailing, first }: { title: string; actionLabel?: string; onAction?: () => void; trailing?: string; first?: boolean }) {
  const t = useTokens();
  return (
    <View style={[styles.section, first && { marginTop: 4 }]}>
      <Text accessibilityRole="header" style={[type.section, { color: t.ink }]}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="link" hitSlop={10}><Text style={{ fontSize: 15, fontWeight: '500', color: t.link }}>{actionLabel}</Text></Pressable>
      ) : trailing ? <Text style={[type.sub, { color: t.secondary }]}>{trailing}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  brandbar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 20, paddingRight: 12, paddingTop: 4, paddingBottom: 8, minHeight: 52 },
  brandPress: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  wordmark: { fontSize: 19, lineHeight: 21, fontWeight: '700', letterSpacing: -0.4 },
  largeRoot: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  ltRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginRight: -8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  titleTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  wash: { position: 'absolute', top: 0, left: 0, right: 0 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  navbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingLeft: 8, paddingRight: 12 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingRight: 8 },
  large: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10 },
  actionbar: { paddingTop: 12, paddingHorizontal: 20, borderTopWidth: 1, gap: 10 },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 26, marginBottom: 10 },
});
