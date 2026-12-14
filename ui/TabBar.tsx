import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useTokens } from './useTokens';
import { useAuthMotion } from './AuthMotion';
import { hidesTabBarForKeyboard, useKeyboardVisible } from './keyboard';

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
      style={[styles.bar, { backgroundColor: t.isDark ? 'rgba(22,43,45,0.96)' : 'rgba(255,255,255,0.96)', borderTopColor: t.separator, paddingBottom: bottom, opacity: reveal }]}
    >
      {TABS.map(([name, label, icon]) => {
        const route = state.routes.find(item => item.name === name);
        const disabled = !route;
        const focused = route ? state.routes[state.index]?.key === route.key : false;
        const color = focused ? t.link : t.tertiary;
        const badge = badges?.[name] ?? 0;
        const onPress = () => {
          if (disabled || !route) return;
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return (
          <Pressable
            key={name}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused, disabled }}
            accessibilityLabel={badge ? `${label}, ${badge} new` : label}
            onPress={onPress}
            onLongPress={() => { if (route) emitter.emit({ type: 'tabLongPress', target: route.key }); }}
            style={({ pressed }) => [styles.tab, pressed && { transform: [{ scale: 0.97 }] }]}
          >
            <Icon name={icon} size={25} color={color} strokeWidth={focused ? 2.1 : 1.7} />
            <Text numberOfLines={1} style={[styles.label, { color }]}>{label}</Text>
            {badge > 0 ? (
              <View style={[styles.badge, { backgroundColor: t.badge, borderColor: t.surface }]}>
                <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 7, paddingHorizontal: 6, borderTopWidth: 1, flexShrink: 0 },
  tab: { flex: 1, alignItems: 'center', gap: 3, minWidth: 64, minHeight: 48, paddingTop: 3, borderRadius: 14 },
  label: { fontSize: 11, lineHeight: 13, fontWeight: '500' },
  badge: { position: 'absolute', top: 0, left: '50%', marginLeft: 6, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700', lineHeight: 12 },
});
