import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { radius, type } from './tokens';
import { useTokens } from './useTokens';

export function Chip({ label, icon, selected, onPress }: { label: string; icon?: IconName; selected?: boolean; onPress?: () => void }) {
  const t = useTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: t.ink } : { backgroundColor: t.surface, borderWidth: 1, borderColor: t.separator },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={selected ? t.foundation : t.ink} /> : null}
      <Text style={[type.sub, { fontWeight: '500', color: selected ? t.foundation : t.ink }]}>{label}</Text>
    </Pressable>
  );
}

/** Horizontal row of chips that bleeds to the screen edges. */
export function ChipRow({ children, gap = 8 }: { children: ReactNode; gap?: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap, paddingVertical: 2 }}>
      {children}
    </ScrollView>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTokens();
  return (
    <View accessibilityRole="tablist" style={[styles.seg, { backgroundColor: t.subtle }]}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[styles.segBtn, on && [styles.segOn, { backgroundColor: t.raised }]]}>
            <Text style={[type.sub, { color: on ? t.ink : t.secondary, fontWeight: on ? '600' : '500' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Large tappable tile used for event type and service choices. */
export function Choice({ label, icon, selected, onPress, compact }: { label: string; icon: IconName; selected?: boolean; onPress?: () => void; compact?: boolean }) {
  const t = useTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: !!selected }}
      style={({ pressed }) => [
        styles.choice,
        { minHeight: compact ? 78 : 96, backgroundColor: selected ? t.tint : t.surface, borderColor: selected ? t.link : t.separator, borderWidth: selected ? 2 : 1, padding: selected ? 13 : 14 },
        pressed && { transform: [{ scale: 0.98 }] },
      ]}
    >
      <Icon name={icon} size={22} color={t.link} />
      <Text style={[type.sub, { color: t.ink, fontSize: 15, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}

export function Stepper({ step, total, label }: { step: number; total: number; label?: string }) {
  const t = useTokens();
  return (
    <View accessible accessibilityLabel={label ?? `Step ${step} of ${total}`}>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
        {Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < step ? t.link : t.subtle }} />)}
      </View>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>{label ?? `Step ${step} of ${total}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 14, borderRadius: radius.chip },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 12, gap: 2 },
  segBtn: { flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segOn: { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  choice: { flex: 1, borderRadius: 16, alignItems: 'flex-start', gap: 10 },
});
