import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { type } from './tokens';
import { useTokens } from './useTokens';

export type RowTone = 'brand' | 'ok' | 'warn' | 'bad' | 'neutral';

/**
 * One row of a list, the same as the customer app's, so both apps read alike:
 *   [icon]  Title .................................... right  ›
 *           ● Status · fact
 *           who or where · detail                 (optional)
 * With an `action`, its small button takes the chevron's place, and the fact moves to its own line so it is never cut:
 *   [icon]  Title ...................... right  [ Reply ]
 *           ● Status
 *           fact
 * The status is a coloured dot and a word (never colour alone) and is never cut (it wraps, up to two lines); the fact after it (an amount,
 * a budget) and the last line truncate. The title takes up to two lines. The button sits beside the row's button, not inside it, so screen
 * readers reach both.
 */
export const ListRow = memo(function ListRow({ icon, tone = 'brand', title, right, sub, detail, status, fact, action, onPress, accessibilityLabel }: {
  icon: IconName; tone?: RowTone; title: string; right?: string; sub?: string; detail?: string; status?: [string, RowTone];
  /** Said after the status on the same line: "● Awaiting payment · ₹85,000". */
  fact?: string;
  /** A small primary button for the one thing to do now ("Reply", "Pay"), instead of the chevron. */
  action?: { label: string; onPress: () => void };
  onPress?: () => void; accessibilityLabel?: string;
}) {
  const t = useTokens();
  const colors = { brand: [t.tint, t.link], ok: [t.successBg, t.success], warn: [t.warningBg, t.warning], bad: [t.dangerBg, t.danger], neutral: [t.subtle, t.secondary] } as const;
  const [bg, fg] = colors[tone];
  const statusColor = status ? colors[status[1]][1] : t.secondary;
  const meta = [sub, detail].filter(Boolean).join(' · ');
  return (
    <View style={styles.wrap}>
      <Pressable style={styles.press} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [title, right, status?.[0], fact, sub, detail].filter(Boolean).join(', ')}>
        {({ pressed }) => (
          <View style={[styles.row, action && styles.rowAction, pressed && { backgroundColor: t.press }]}>
            <View style={[styles.icon, { backgroundColor: bg }]}><Icon name={icon} size={19} color={fg} /></View>
            <View style={styles.body}>
              <View style={styles.line}>
                <Text numberOfLines={2} style={[styles.title, { color: t.ink }]}>{title}</Text>
                {right ? <Text numberOfLines={1} style={[styles.right, { color: t.secondary }]}>{right}</Text> : null}
              </View>
              {status ? (
                <View style={styles.status}>
                  <View style={[styles.dot, { backgroundColor: statusColor }]} />
                  {/* Never cut: it wraps, and with a fact beside it keeps to three quarters of the line so the fact always shows. */}
                  <Text numberOfLines={2} style={[styles.meta, fact && !action ? styles.keep : styles.shrink, { color: statusColor, fontWeight: '600' }]}>{status[0]}</Text>
                  {/* The line's gap is the space before the middle dot. */}
                  {fact && !action ? <Text numberOfLines={1} style={[styles.meta, { color: t.secondary, flex: 1, minWidth: 0 }]}>{`· ${fact}`}</Text> : null}
                </View>
              ) : null}
              {/* Beside a button the line is short: the fact (an amount) takes its own line under the status, so it is never cut. */}
              {fact && (action || !status) ? <Text numberOfLines={1} style={[styles.meta, { color: t.secondary, marginTop: 2 }]}>{fact}</Text> : null}
              {meta ? <Text numberOfLines={1} style={[styles.meta, { color: t.secondary, marginTop: 2 }]}>{meta}</Text> : null}
            </View>
            {action ? null : <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />}
          </View>
        )}
      </Pressable>
      {action ? <View style={styles.action}><Button label={action.label} size="sm" variant="primary" accessibilityHint={title} onPress={action.onPress} /></View> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  // The same row as Cell: 16 pt padding + 36 pt icon + 14 pt gap, where the inset Group draws its separators.
  wrap: { flexDirection: 'row', alignItems: 'center' },
  press: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingVertical: 10, paddingHorizontal: 16 },
  rowAction: { paddingRight: 8 },
  action: { paddingRight: 16, paddingLeft: 4 },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center' },
  title: { ...type.bodyStrong, flex: 1, minWidth: 0 },
  right: { ...type.foot, fontWeight: '600', marginLeft: 10, fontVariant: ['tabular-nums'] },
  status: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 3 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 6 },
  meta: { fontSize: 14, lineHeight: 19 },
  shrink: { flexShrink: 1, minWidth: 0 },
  keep: { flexShrink: 0, maxWidth: '75%' },
});
