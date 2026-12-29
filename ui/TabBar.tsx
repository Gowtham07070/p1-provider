import type { Tabs } from 'expo-router';
import { useEffect, useRef, type ComponentProps } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useTokens } from './useTokens';
import { motionReduced, useAuthMotion } from './AuthMotion';
import { selectionTick } from './haptics';
import { hidesTabBarForKeyboard, useKeyboardVisible } from './keyboard';
import { shadow } from './tokens';

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Route name → v2 label and icon. Route names are unchanged so existing links keep working. */
const TABS: [route: string, label: string, icon: IconName][] = [
  ['dashboard', 'Today', 'home'],
  ['enquiries', 'Leads', 'doc'],
  ['bookings', 'Bookings', 'calendar'],
  ['messages', 'Messages', 'chat'],
  ['profile', 'Business', 'briefcase'],
];

/** v2 tab bar with sized Pressable targets. `badges` takes real counts only. */
export function TabBar({ state, emitter, navigateToTab, insets, badges }: BarProps & { badges?: Partial<Record<string, number>> }) {
  const t = useTokens();
  const { reveal } = useAuthMotion();
  // The design leaves 30 pt under the labels on a phone with a home indicator (34 pt inset).
  const bottom = Math.max(insets.bottom - 4, Platform.OS === 'android' ? 16 : 6);
  const keyboardVisible = useKeyboardVisible();
  if (hidesTabBarForKeyboard(Platform.OS, keyboardVisible)) return null;
  return (
    <Animated.View
      accessibilityRole="tablist"
      style={[styles.bar, { backgroundColor: t.isDark ? 'rgba(32,32,36,0.98)' : 'rgba(255,255,255,0.98)', borderTopWidth: 0, boxShadow: shadow(t.elevTabBar), paddingBottom: bottom, opacity: reveal }]}
    >
      {TABS.map(([name, label, icon]) => {
        const route = state.routes.find(item => item.name === name);
        const disabled = !route;
        const focused = route ? state.routes[state.index]?.key === route.key : false;
        const badge = badges?.[name] ?? 0;
        const onPress = () => {
          if (disabled || !route) return;
          // Tapping the open tab again lets the screen scroll back to the top (useScrollToTop listens for this event).
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) { selectionTick(); navigateToTab(route.key); }
        };
        return (
          <TabItem key={name} testID={`tab-${name}`} label={label} icon={icon} focused={focused} disabled={disabled} badge={badge} onPress={onPress}
            onLongPress={() => { if (route) emitter.emit({ type: 'tabLongPress', target: route.key }); }} />
        );
      })}
    </Animated.View>
  );
}

/**
 * One tab: an active-indicator pill springs in behind the icon when the tab is selected (Material 3), and the item dips slightly while
 * pressed. With Reduce motion on, the pill simply appears.
 */
function TabItem({ testID, label, icon, focused, disabled, badge, onPress, onLongPress }: {
  testID?: string; label: string; icon: IconName; focused: boolean; disabled: boolean; badge: number; onPress: () => void; onLongPress: () => void;
}) {
  const t = useTokens();
  const selected = useRef(new Animated.Value(focused ? 1 : 0)).current;
  const pressed = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (motionReduced()) { selected.setValue(focused ? 1 : 0); return; }
    Animated.spring(selected, { toValue: focused ? 1 : 0, useNativeDriver: true, speed: 22, bounciness: focused ? 6 : 0 }).start();
  }, [focused, selected]);
  const press = (to: number) => {
    if (motionReduced()) return;
    Animated.timing(pressed, { toValue: to, duration: to ? 70 : 140, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  };
  const color = focused ? t.link : t.tertiary;
  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="tab"
      accessibilityState={{ selected: focused, disabled }}
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      style={styles.tab}
    >
      <Animated.View style={[styles.item, { transform: [{ scale: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) }] }]}>
        <View style={styles.iconWrap}>
          <Animated.View
            pointerEvents="none"
            style={[styles.pill, { backgroundColor: t.tint, opacity: selected, transform: [{ scaleX: selected.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }] }]}
          />
          {/* Its own layer above the pill: the pill is positioned and animated, so on web it would otherwise paint over the icon. */}
          <View style={styles.iconLayer}><Icon name={icon} size={24} color={color} strokeWidth={focused ? 2.1 : 1.7} /></View>
        </View>
        <Text numberOfLines={1} style={[styles.label, { color, fontWeight: focused ? '600' : '500' }]}>{label}</Text>
      </Animated.View>
      {badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: t.badge, borderColor: t.surface }]}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // No line along the top: only a faint shadow separates the bar from the page.
  bar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 7, paddingHorizontal: 6, flexShrink: 0 },
  tab: { flex: 1, alignItems: 'center', minWidth: 64, minHeight: 48, paddingTop: 2 },
  item: { alignItems: 'center', gap: 2 },
  iconWrap: { width: 60, height: 30, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 15 },
  iconLayer: { zIndex: 1 },
  label: { fontSize: 11, lineHeight: 13, fontWeight: '500' },
  badge: { position: 'absolute', top: 0, left: '50%', marginLeft: 6, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700', lineHeight: 12 },
});
