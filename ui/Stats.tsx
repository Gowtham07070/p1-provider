import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Icon, type IconName } from './Icon';
import type { Tone } from './List';
import { useTokens } from './useTokens';

/**
 * A count with a label ("3 New"), the summary strip under a tab's title (as in Airbnb Host, Uber Driver and the food-delivery partner
 * apps). Coloured by meaning; tappable when it filters or opens something, and then shows as selected while its filter is on.
 */
export function StatPill({ value, label, tone = 'brand', icon, onPress, selected }: {
  value?: number | string; label: string; tone?: Tone | 'neutral'; icon?: IconName; onPress?: () => void; selected?: boolean;
}) {
  const t = useTokens();
  const [bg, fg] = { brand: [t.tint, t.link], ok: [t.successBg, t.success], warn: [t.warningBg, t.warning], bad: [t.dangerBg, t.danger], neutral: [t.subtle, t.secondary] }[tone];
  const text = value === undefined || value === '' ? label : `${value} ${label}`;
  const content = (
    <>
      {icon ? <Icon name={icon} size={15} color={fg} /> : null}
      {value !== undefined && value !== '' ? <Text style={[styles.value, { color: fg }]}>{value}</Text> : null}
      <Text numberOfLines={1} style={[styles.label, { color: fg }]}>{label}</Text>
    </>
  );
  const base = [styles.pill, { backgroundColor: bg, borderColor: selected ? fg : 'transparent' }];
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={text} accessibilityState={{ selected: !!selected }} hitSlop={4}
      style={({ pressed }) => [...base, pressed && { opacity: 0.7 }]}>{content}</Pressable>
  ) : (
    <Pressable disabled accessibilityLabel={text} style={base}>{content}</Pressable>
  );
}

/** A row of stat pills that scrolls sideways when it does not fit. */
export function StatRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1.5 },
  value: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { fontSize: 13, fontWeight: '600' },
});
