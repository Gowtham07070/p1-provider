import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { selectionTick } from './haptics';
import { reduceMotion } from './motion';
import { Icon, type IconName } from './Icon';
import { radius, type } from './tokens';
import { useTokens } from './useTokens';

/** A filter or choice chip. `count`, when given, shows after the label (a filter's number of matches) and is read out with it. */
export function Chip({ label, icon, selected, onPress, count }: { label: string; icon?: IconName; selected?: boolean; onPress?: () => void; count?: number }) {
  const t = useTokens();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={count == null ? label : `${label}, ${count}`}
      style={({ pressed }) => [
        styles.chip,
        selected ? { backgroundColor: t.ink } : { backgroundColor: t.surface, borderWidth: 1, borderColor: t.controlEdge },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={selected ? t.foundation : t.ink} /> : null}
      <Text style={[type.sub, { fontWeight: '500', color: selected ? t.foundation : t.ink }]}>{label}</Text>
      {count == null ? null : <Text style={[type.sub, { fontWeight: '600', color: selected ? t.foundation : t.secondary }]}>{count}</Text>}
    </Pressable>
  );
}

/** Horizontal row of chips that bleeds to the screen edges. */
/**
 * A row of chips. By default it scrolls sideways; with `wrap` every chip stays in view, flowing onto a second line when needed
 * (use it when people must see all the options, such as filters).
 */
export function ChipRow({ children, gap = 8, wrap }: { children: ReactNode; gap?: number; wrap?: boolean }) {
  if (wrap) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, paddingVertical: 2 }}>{children}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap, paddingVertical: 2 }}>
      {children}
    </ScrollView>
  );
}

/**
 * Segmented control with a sliding thumb: the white thumb glides to the tapped option on a light spring and the labels change as it
 * moves. `commitDelay` lets the slide land before the change is applied (Appearance uses it so the theme swaps after the slide).
 * A light haptic tick on each change; with Reduce motion on, the thumb jumps.
 */
/** An option can be `disabled`: it shows greyed out and ignores taps (for a step that is not open yet). */
export function Segmented<T extends string>({ options, value, onChange, commitDelay = 0 }: { options: readonly { value: T; label: string; disabled?: boolean }[]; value: T; onChange: (v: T) => void; commitDelay?: number }) {
  const t = useTokens();
  const [shown, setShown] = useState(value);
  // Where each option actually sits, as laid out: the thumb follows these, so it always lines up with its label.
  const [slots, setSlots] = useState<{ x: number; width: number }[]>([]);
  const slide = useRef(new Animated.Value(0)).current;
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const PAD = 3, GAP = 2;
  const indexOf = (v: T) => Math.max(0, options.findIndex(o => o.value === v));
  const current = slots[indexOf(shown)];

  const moveTo = (next: T, animate = true) => {
    const target = slots[indexOf(next)];
    if (!target) return;
    if (!animate || reduceMotion()) slide.setValue(target.x);
    else Animated.spring(slide, { toValue: target.x, useNativeDriver: true, speed: 18, bounciness: 5 }).start();
  };
  // Once laid out (or laid out again, e.g. after rotating), put the thumb under the shown option without animating.
  useEffect(() => { moveTo(shown, false); }, [slots]);
  // A change from outside (another screen, a restored setting) moves the thumb too.
  useEffect(() => { if (value !== shown) { setShown(value); moveTo(value); } }, [value]);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);

  const measure = (index: number, x: number, width: number) => setSlots(previous => {
    if (previous[index]?.x === x && previous[index]?.width === width) return previous;
    const next = [...previous];
    next[index] = { x, width };
    return next;
  });

  const pick = (next: T) => {
    if (next === shown) return;
    selectionTick();
    setShown(next);
    moveTo(next);
    if (pending.current) clearTimeout(pending.current);
    if (commitDelay > 0 && !reduceMotion()) pending.current = setTimeout(() => { pending.current = null; onChange(next); }, commitDelay);
    else onChange(next);
  };

  return (
    // The border sits on an outer frame, so the measured option positions (and the thumb that follows them) are unaffected.
    <View style={[styles.segFrame, { borderWidth: t.hairline, borderColor: t.edge }]}>
    <View accessibilityRole="tablist" style={[styles.seg, { backgroundColor: t.segTrack, padding: PAD, gap: GAP }]}>
      {current ? (
        <Animated.View pointerEvents="none" style={[styles.thumb, styles.segOn, {
          width: current.width, top: PAD, bottom: PAD, left: 0, backgroundColor: t.segThumb, borderWidth: 1, borderColor: t.segThumbEdge,
          transform: [{ translateX: slide }],
        }]} />
      ) : null}
      {options.map((o, index) => {
        const on = o.value === shown;
        return (
          <Pressable key={o.value} onPress={() => pick(o.value)} disabled={o.disabled && !on} onLayout={e => measure(index, e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
            accessibilityRole="tab" accessibilityState={{ selected: on, disabled: !!o.disabled && !on }}
            // Before the options are measured (the first frame, often mid-transition) the selected option draws the thumb itself,
            // so the highlight is there from the start instead of popping in.
            style={[styles.segBtn, on && !current && { backgroundColor: t.segThumb, borderWidth: 1, borderColor: t.segThumbEdge }]}>
            <Text style={[type.sub, { color: on ? t.ink : t.secondary, fontWeight: on ? '600' : '500', opacity: o.disabled && !on ? 0.45 : 1 }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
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
  segFrame: { borderRadius: 13 },
  seg: { flexDirection: 'row', borderRadius: 12 },
  thumb: { position: 'absolute', borderRadius: 9 },
  segBtn: { flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segOn: { shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  choice: { flex: 1, borderRadius: 16, alignItems: 'flex-start', gap: 10 },
});
