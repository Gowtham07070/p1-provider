import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Animated, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MotionLogo, useAuthMotion } from './AuthMotion';
import { OfflineStrip } from './Feedback';
import { Icon, type IconName } from './Icon';
import { footerBottomPadding, keyboardBehavior, useKeyboardVisible } from './keyboard';
import { type } from './tokens';
import { useTokens } from './useTokens';

export function IconButton({ icon, label, onPress, filled }: { icon: IconName; label: string; onPress?: () => void; filled?: boolean }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.iconBtn, filled && { backgroundColor: t.surface, borderWidth: 1, borderColor: t.separator }, pressed && { backgroundColor: t.press }]}>
      <Icon name={icon} size={22} color={t.link} />
    </Pressable>
  );
}

/**
 * Headers from the v2 design. The partner app has no notifications screen yet, so there is no bell;
 * put any header action in `right`.
 */
export type Header =
  | { kind: 'brand'; title: string; sub?: string; right?: ReactNode }
  | { kind: 'root'; title: string; sub?: string; right?: ReactNode }
  | { kind: 'back'; backLabel: string; onBack?: () => void; title?: string; sub?: string; right?: ReactNode }
  | { kind: 'none' };

type ScreenProps = {
  header: Header;
  children: ReactNode;
  footer?: ReactNode;
  /** Tab screens sit above the tab bar, so the footer needs no home-indicator padding. */
  tabs?: boolean;
  scroll?: boolean;
  offline?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  contentGap?: number;
  /** Fades the header, back bar and footer in (used by the sign-in logo glide). */
  chromeOpacity?: Animated.Value;
  scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
};

export function Screen({ header, children, footer, tabs, scroll = true, offline, refreshControl, contentGap, chromeOpacity, scrollRef }: ScreenProps) {
  const t = useTokens();
  const { reveal } = useAuthMotion();
  const chrome = chromeOpacity ? { opacity: chromeOpacity } : null;
  const revealed = header.kind === 'brand' ? { opacity: reveal } : null;
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const body = scroll ? (
    <ScrollView
      ref={scrollRef}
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
      {offline ? <OfflineStrip /> : null}
      {header.kind === 'brand' ? (
        <View style={styles.brandbar}>
          <MotionLogo slot="brand" size={40} rounded={10} />
          <Animated.View style={[{ flex: 1, minWidth: 0 }, revealed]}>
            <Text style={[styles.wordmark, { color: t.ink }]}>{header.title}</Text>
            {header.sub ? <Text numberOfLines={1} style={[type.foot, { color: t.secondary, marginTop: 3 }]}>{header.sub}</Text> : null}
          </Animated.View>
          <Animated.View style={[styles.right, revealed]}>{header.right}</Animated.View>
        </View>
      ) : header.kind === 'root' ? (
        <View style={styles.largeRoot}>
          <View style={styles.ltRow}>
            <Text accessibilityRole="header" style={[type.largeTitle, { color: t.ink, flexShrink: 1 }]}>{header.title}</Text>
            <View style={styles.right}>{header.right}</View>
          </View>
          {header.sub ? <Text style={[type.body, { fontSize: 15, lineHeight: 21, color: t.secondary, marginTop: 6 }]}>{header.sub}</Text> : null}
        </View>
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
  wordmark: { fontSize: 19, lineHeight: 21, fontWeight: '700', letterSpacing: -0.4 },
  largeRoot: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 },
  ltRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginRight: -8 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  navbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingLeft: 8, paddingRight: 12 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingRight: 8 },
  large: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10 },
  actionbar: { paddingTop: 12, paddingHorizontal: 20, borderTopWidth: 1, gap: 10 },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 26, marginBottom: 10 },
});
