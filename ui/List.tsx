import { Children, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { radius, shadow, type } from './tokens';
import { useTokens } from './useTokens';

export type Tone = 'brand' | 'ok' | 'warn' | 'bad';

/** Inset grouped list. Separators are drawn between rows, inset past the icon. */
export function Group({ children, inset = 62, style }: { children: ReactNode; inset?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTokens();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[{ borderRadius: radius.group, borderWidth: t.hairline, borderColor: t.edge, boxShadow: shadow(t.elevCard) }, style]}>
    <View style={{ backgroundColor: t.surface, borderRadius: radius.group - t.hairline, overflow: 'hidden' }}>
      {rows.map((row, i) => (
        <View key={row.key ?? i}>
          {row}
          {/* Drawn over the row's top edge, as in the design, so separators add no height. */}
          {i > 0 ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: inset, right: 0, height: StyleSheet.hairlineWidth * 2, backgroundColor: t.separator }} /> : null}
        </View>
      ))}
    </View>
    </View>
  );
}

type CellProps = {
  title: string;
  sub?: string;
  icon?: IconName;
  /** Text in the icon box instead of an icon, such as a step number. */
  mark?: string;
  /** Round icon box, as in step lists. */
  round?: boolean;
  tone?: Tone;
  trailing?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  accessibilityLabel?: string;
};

export function Cell({ title, sub, icon, mark, round, tone = 'brand', trailing, onPress, chevron, accessibilityLabel }: CellProps) {
  const t = useTokens();
  const toneColors = {
    brand: [t.tint, t.link],
    ok: [t.successBg, t.success],
    warn: [t.warningBg, t.warning],
    bad: [t.dangerBg, t.danger],
  } as const;
  const [bg, fg] = toneColors[tone];
  const showChevron = chevron ?? !!onPress;
  const body = (pressed: boolean) => (
    <View style={[styles.cell, pressed && { backgroundColor: t.press }]}>
      {icon || mark ? (
        <View style={[styles.ic, round && { borderRadius: 18 }, { backgroundColor: bg }]}>
          {icon ? <Icon name={icon} size={20} color={fg} /> : <Text style={{ fontSize: 16, fontWeight: '400', color: fg }}>{mark}</Text>}
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.bodyStrong, { color: t.ink }]}>{title}</Text>
        {sub ? <Text style={[type.sub, { lineHeight: 19, color: t.secondary, marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {trailing || showChevron ? (
        <View style={styles.trail}>
          {typeof trailing === 'string' ? <Text style={[type.body, { color: t.tertiary }]}>{trailing}</Text> : trailing}
          {showChevron ? <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} /> : null}
        </View>
      ) : null}
    </View>
  );
  if (!onPress) return <View accessible accessibilityLabel={accessibilityLabel ?? [title, sub].filter(Boolean).join('. ')}>{body(false)}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [title, sub].filter(Boolean).join('. ')}>
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 11, paddingHorizontal: 14 },
  ic: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  trail: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
});
