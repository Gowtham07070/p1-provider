import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  WEEKDAYS, dayText, displayDay, inRange, isWeekend, monthChoices, monthGrid, monthHasPickable, monthText, shiftMonth,
  startMonth, today, yearHasPickable, type DayCell,
} from '@/services/calendar.mjs';
import { BottomSheet } from './BottomSheet';
import { Icon, type IconName } from './Icon';
import { type } from './tokens';
import { useTokens } from './useTokens';

type DateFieldProps = {
  label: string;
  /** The chosen day as YYYY-MM-DD, or empty. */
  value: string;
  onChange: (value: string) => void;
  /** Says "(optional)" by the label, and shows a clear (x) button in the field once a day is chosen. */
  optional?: boolean;
  error?: string;
  hint?: string;
  /** The earliest day that can be picked (YYYY-MM-DD). Today when left out. */
  min?: string;
  /** The latest day that can be picked (YYYY-MM-DD). No limit when left out. */
  max?: string;
  placeholder?: string;
  /** Leaves the label off screen (it is still read out): when a heading above already says what the date is for. */
  hideLabel?: boolean;
  disabled?: boolean;
  testID?: string;
};

/** Opens the calendar from outside, e.g. from a "Pick a date" chip. */
export type DateFieldHandle = { open: () => void };

/**
 * A date, picked from a calendar instead of typed. Looks like the other fields (label, ring, hint or error below) and shows the day as
 * DD/MM/YYYY. Tapping it opens a month calendar in a sheet that slides up from the bottom of the screen. Only the days
 * between `min` (today by default) and `max` can be picked; the others are greyed out. The value is YYYY-MM-DD, or empty.
 */
export const DateField = forwardRef<DateFieldHandle, DateFieldProps>(function DateField(
  { label, value, onChange, optional, error, hint, min, max, placeholder = 'Choose a date', hideLabel, disabled, testID }, ref,
) {
  const t = useTokens();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);

  const openCalendar = useCallback(() => {
    if (disabled) return;
    if (!Keyboard.isVisible()) { setOpen(true); return; }
    // Nothing is typed here: the keyboard goes first, and the sheet comes up once it has closed.
    let done = false;
    const finish = () => {
      if (done) return;
      done = true; subscription.remove(); clearTimeout(fallback);
      if (alive.current) setOpen(true);
    };
    const subscription = Keyboard.addListener('keyboardDidHide', finish);
    const fallback = setTimeout(finish, 700);
    Keyboard.dismiss();
  }, [disabled]);
  useImperativeHandle(ref, () => ({ open: openCalendar }), [openCalendar]);

  const shown = displayDay(value);
  const clearable = !!optional && !!shown && !disabled;
  const strong = !!error || open;
  const ring = error ? t.danger : open ? t.link : t.controlEdge;
  const pad = strong ? 13 : 14;
  return (
    <View style={{ marginTop: hideLabel ? 0 : 16 }}>
      {hideLabel ? null : (
        <Text style={[type.sub, { color: t.ink, fontWeight: '600', marginBottom: 7, marginHorizontal: 2 }]}>
          {label}
          {optional ? <Text style={{ color: t.secondary, fontWeight: '400' }}> (optional)</Text> : null}
        </Text>
      )}
      <View style={[styles.box, { backgroundColor: pressed ? t.press : t.surface, borderColor: ring, borderWidth: strong ? 2 : 1, opacity: disabled ? 0.55 : 1 }]}>
        <Pressable
          onPress={openCalendar}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          disabled={disabled}
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${shown ? dayText(value) : 'not chosen'}`}
          accessibilityHint={error ? `${error} Opens a calendar.` : 'Opens a calendar'}
          accessibilityState={{ disabled: !!disabled, expanded: open }}
          style={[styles.press, { paddingLeft: pad, paddingRight: clearable ? 0 : pad }]}
        >
          <Icon name="calendar" size={20} color={t.tertiary} />
          <Text numberOfLines={1} style={[styles.value, { color: shown ? t.ink : t.tertiary }]}>{shown || placeholder}</Text>
          {clearable ? null : <Icon name="down" size={18} color={t.tertiary} />}
        </Pressable>
        {clearable ? (
          // Beside the field's button, not inside it, so a screen reader can reach it too.
          <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel={`Clear ${label}`} hitSlop={4} style={[styles.clear, { marginRight: pad - 9 }]}>
            {({ pressed: down }) => (
              <View style={[styles.clearDot, { backgroundColor: t.tertiary, opacity: down ? 0.6 : 1 }]}>
                <Icon name="x" size={13} color={t.surface} strokeWidth={2.6} />
              </View>
            )}
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <View accessibilityLiveRegion="polite" style={styles.hint}>
          <Icon name="alert" size={15} color={t.danger} />
          <Text style={[type.foot, { color: t.danger, flex: 1 }]}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={[type.foot, { color: t.secondary, marginTop: 7, marginHorizontal: 2 }]}>{hint}</Text>
      ) : null}
      {open ? (
        <CalendarSheet value={value} min={min ?? today()} max={max} optional={optional} label={label}
          onClosed={() => { if (alive.current) setOpen(false); }} onPick={day => { if (day !== value) onChange(day); }} />
      ) : null}
    </View>
  );
});

/** One week row of the day grid; six of them (and the weekday row) make the fixed height the month chooser also takes. */
const ROW = 40;
const WEEK_ROW = 28;
const BODY = WEEK_ROW + 6 * ROW;

/**
 * The calendar sheet, sliding up from the bottom of the screen while the page dims behind it (see BottomSheet): ‹ month-year › on top,
 * then the month's days (only that month's: the places before the 1st and after the last day are left empty). The month-year pill
 * switches to a chooser of months, a year at a time. Tapping the dimmed backdrop, going back, or swiping the sheet down by its grabber and
 * title closes it without changing anything.
 * A picked day (or Clear, or Today) is marked at once, the sheet slides away, and only then is the day handed to `onPick`, once.
 */
function CalendarSheet({ value, min, max, optional, label, onClosed, onPick }: {
  value: string; min: string; max?: string; optional?: boolean; label: string; onClosed: () => void; onPick: (day: string) => void;
}) {
  const t = useTokens();
  /** The day just tapped (or '' for Clear), marked at once while the sheet slides away; null until then. */
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? value;
  const [view, setView] = useState(() => startMonth(value, min, max));
  /** The year shown in the month chooser, or null while the days are shown. */
  const [chooser, setChooser] = useState<number | null>(null);
  const now = today();
  const cells = useMemo(() => monthGrid(view.year, view.month), [view]);

  const choosing = chooser !== null;
  const before = shiftMonth(view.year, view.month, -1), after = shiftMonth(view.year, view.month, 1);
  const canBack = choosing ? yearHasPickable(chooser - 1, min, max) : monthHasPickable(before.year, before.month, min, max);
  const canForward = choosing ? yearHasPickable(chooser + 1, min, max) : monthHasPickable(after.year, after.month, min, max);
  const step = (by: -1 | 1) => (choosing ? setChooser(chooser + by) : setView(by < 0 ? before : after));
  const showToday = inRange(now, min, max);
  const months = choosing ? monthChoices(chooser, min, max) : [];

  return (
    <BottomSheet title={label} closeLabel="Close the calendar" onClosed={onClosed}>
      {dismiss => {
        // The sheet slides away first; the day is handed over once it has gone. A second tap meanwhile does nothing.
        const pick = (day: string) => { if (dismiss(() => onPick(day))) setPicked(day); };
        return (
          <>
            <View style={styles.header}>
              <Arrow icon="back" label={choosing ? 'Previous year' : 'Previous month'} enabled={canBack} onPress={() => step(-1)} />
              <Pressable
                onPress={() => setChooser(choosing ? null : view.year)}
                accessibilityRole="button"
                accessibilityLabel={choosing ? `${chooser}` : monthText(view.year, view.month)}
                accessibilityHint={choosing ? 'Goes back to the days' : 'Shows the months, to jump to another one'}
                accessibilityState={{ expanded: choosing }}
                hitSlop={4}
                style={({ pressed }) => [styles.pill, { borderColor: t.controlEdge, backgroundColor: pressed ? t.press : t.surface }]}
              >
                <Text numberOfLines={1} style={[type.bodyStrong, { color: t.ink, fontVariant: ['tabular-nums'] }]}>{choosing ? chooser : monthText(view.year, view.month)}</Text>
                <View style={choosing ? styles.flip : null}><Icon name="down" size={16} color={t.secondary} strokeWidth={2} /></View>
              </Pressable>
              <Arrow icon="chev" label={choosing ? 'Next year' : 'Next month'} enabled={canForward} onPress={() => step(1)} />
            </View>

            {choosing ? (
              <View style={{ height: BODY }}>
                {[0, 1, 2, 3].map(row => (
                  <View key={row} style={[styles.row, { flex: 1 }]}>
                    {months.slice(row * 3, row * 3 + 3).map(choice => {
                      const selected = chooser === view.year && choice.month === view.month;
                      const current = `${chooser}-${String(choice.month + 1).padStart(2, '0')}` === now.slice(0, 7);
                      return (
                        <Pressable key={choice.month} disabled={!choice.enabled} onPress={() => { setView({ year: chooser, month: choice.month }); setChooser(null); }}
                          accessibilityRole="button" accessibilityLabel={choice.name} accessibilityState={{ selected, disabled: !choice.enabled }}
                          style={({ pressed }) => [styles.monthTile, selected ? { backgroundColor: t.action } : pressed && choice.enabled ? { backgroundColor: t.press } : null,
                            current && !selected ? { borderWidth: 1.5, borderColor: t.link } : null]}>
                          <Text style={[type.body, { color: selected ? t.onAction : choice.enabled ? t.ink : t.tertiary, fontWeight: selected ? '700' : '500' }, !choice.enabled && !selected ? { opacity: 0.55 } : null]}>{choice.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ height: BODY }}>
                {/* Each day says its own weekday, so the column heads are not read out. */}
                <View style={styles.week} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {WEEKDAYS.map((name, column) => <Text key={name} style={[styles.weekday, { color: isWeekend(column) ? t.link : t.secondary }]}>{name}</Text>)}
                </View>
                {[0, 1, 2, 3, 4, 5].map(row => (
                  <View key={row} style={styles.row}>
                    {cells.slice(row * 7, row * 7 + 7).map((cell, column) => cell
                      ? <Day key={cell.day} cell={cell} enabled={inRange(cell.day, min, max)} selected={cell.day === chosen} isToday={cell.day === now} onPick={pick} />
                      // Before the 1st and after the last day: an empty place, not a day of the month next to it.
                      : <View key={`empty-${column}`} style={styles.cell} />)}
                  </View>
                ))}
              </View>
            )}

            {optional || showToday ? (
              <View style={[styles.footer, { borderTopColor: t.separator }]}>
                {optional ? (
                  <Pressable onPress={() => pick('')} accessibilityRole="button" accessibilityLabel={`Clear ${label}`} style={({ pressed }) => [styles.footButton, pressed && { opacity: 0.6 }]}>
                    <Text style={[type.bodyStrong, { color: t.secondary }]}>Clear</Text>
                  </Pressable>
                ) : <View />}
                {showToday ? (
                  <Pressable onPress={() => pick(now)} accessibilityRole="button" accessibilityLabel={`Today, ${dayText(now)}`} style={({ pressed }) => [styles.footButton, pressed && { opacity: 0.6 }]}>
                    <Text style={[type.bodyStrong, { color: t.link }]}>Today</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </>
        );
      }}
    </BottomSheet>
  );
}

function Arrow({ icon, label, enabled, onPress }: { icon: IconName; label: string; enabled: boolean; onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} disabled={!enabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !enabled }}
      style={({ pressed }) => [styles.arrow, pressed && { backgroundColor: t.press }, !enabled && { opacity: 0.3 }]}>
      <Icon name={icon} size={22} color={t.link} strokeWidth={2.2} />
    </Pressable>
  );
}

/**
 * One day, in the app's own theme: Saturdays and Sundays in the accent colour; a filled square when chosen; a ring for today; faded when
 * it cannot be picked.
 */
function Day({ cell, enabled, selected, isToday, onPick }: { cell: DayCell; enabled: boolean; selected: boolean; isToday: boolean; onPick: (day: string) => void }) {
  const t = useTokens();
  const color = selected ? t.onAction : !enabled ? t.tertiary : cell.weekend ? t.link : t.ink;
  return (
    <Pressable disabled={!enabled} onPress={() => onPick(cell.day)} accessibilityRole="button" accessibilityLabel={isToday ? `${dayText(cell.day)}, today` : dayText(cell.day)}
      accessibilityState={{ selected, disabled: !enabled }} style={styles.cell}>
      {({ pressed }) => (
        <View style={[styles.mark, selected ? { backgroundColor: t.action } : pressed ? { backgroundColor: t.press } : null, isToday && !selected ? { borderWidth: 1.5, borderColor: t.link } : null]}>
          <Text style={[styles.date, { color, fontWeight: selected ? '700' : '400' }, !enabled && !selected ? { opacity: 0.55 } : null]}>{cell.date}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'stretch', minHeight: 52, borderRadius: 14 },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  value: { flex: 1, minWidth: 0, fontSize: 17, paddingVertical: 14, fontVariant: ['tabular-nums'] },
  clear: { width: 40, alignItems: 'center', justifyContent: 'center' },
  clearDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  hint: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 7, marginHorizontal: 2 },
  // The sheet itself (rounded top corners, grabber, title, the dimmed page behind) is BottomSheet's.
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, flexShrink: 1 },
  flip: { transform: [{ rotate: '180deg' }] },
  week: { flexDirection: 'row', height: WEEK_ROW, alignItems: 'center' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row' },
  cell: { flex: 1, height: ROW },
  mark: { flex: 1, margin: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  date: { fontSize: 16, fontVariant: ['tabular-nums'] },
  monthTile: { flex: 1, margin: 3, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth },
  footButton: { minHeight: 44, minWidth: 64, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
