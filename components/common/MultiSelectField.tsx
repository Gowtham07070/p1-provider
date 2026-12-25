import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, typography, useTheme } from '@/constants/theme';
import { filterOptions } from '@/services/option-filter.mjs';
import { keyboardBehavior } from '@/ui/keyboard';

/** A choice in the list. `locked` shows it ticked and unchangeable (for example, already saved); `always` keeps it in the list whatever is searched. */
export type MultiSelectOption = { value: string; label: string; hint?: string; locked?: boolean; always?: boolean };

/**
 * A dropdown that takes several choices: a field showing how many are chosen that opens the full list in a sheet, with a search box when the
 * list is long. Tapping a row ticks or unticks it; Done closes the sheet. Used for lists too long to lay out on the screen.
 */
export function MultiSelectField({
  label, placeholder = 'Choose…', options, values, onChange, disabled = false, emptyMessage = 'Nothing to choose from yet.',
  searchPlaceholder, noMatchMessage, max,
}: {
  label: string;
  placeholder?: string;
  options: readonly MultiSelectOption[];
  values: readonly string[];
  onChange: (values: string[]) => void;
  disabled?: boolean;
  emptyMessage?: string;
  /** Shows a search box with this placeholder. It matches every typed word against each label and hint, as SelectField's search does. */
  searchPlaceholder?: string;
  noMatchMessage?: string;
  /** The most options that can be ticked. */
  max?: number;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = useMemo(() => new Set(values), [values]);
  const shown = useMemo(() => searchPlaceholder ? filterOptions(options, query) as MultiSelectOption[] : options, [options, query, searchPlaceholder]);
  const full = max !== undefined && values.length >= max;
  const toggle = (value: string) => {
    if (chosen.has(value)) onChange(values.filter(item => item !== value));
    else if (!full) onChange([...values, value]);
  };
  const close = () => { setOpen(false); setQuery(''); };
  const summary = values.length === 0 ? placeholder
    : values.length === 1 ? (options.find(option => option.value === values[0])?.label ?? '1 chosen')
    : `${values.length} chosen`;
  return <View style={s.field}>
    <Text style={[s.label, { color: colors.text }]}>{label}</Text>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${values.length ? `${values.length} chosen` : 'none chosen'}`}
      accessibilityHint="Opens the list; you can choose more than one"
      accessibilityState={{ disabled, expanded: open }}
      disabled={disabled}
      onPress={() => setOpen(true)}
      style={({ pressed }) => [s.control, { backgroundColor: colors.input, borderColor: open ? colors.primary : colors.border, opacity: disabled ? .45 : pressed ? .82 : 1 }]}>
      <Text numberOfLines={1} style={[s.value, { color: values.length ? colors.text : colors.secondary }]}>{summary}</Text>
      <Ionicons name="chevron-down" size={18} color={colors.secondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      {/* The search box opens the keyboard; the sheet moves up so the list stays above it. */}
      <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={{ flex: 1 }}>
      <Pressable accessibilityLabel="Close the list" style={s.backdrop} onPress={close}>
        <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* Taps inside the sheet must not reach the backdrop, which closes it. */}
          <Pressable accessible={false} onPress={() => undefined} style={s.sheetInner}>
            <View style={s.sheetHeader}>
              <Text accessibilityRole="header" style={[s.sheetTitle, { color: colors.text }]}>{label}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Done, ${values.length} chosen`} onPress={close} hitSlop={10} style={s.done}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 16 }}>Done{values.length ? ` (${values.length})` : ''}</Text>
              </Pressable>
            </View>
            {searchPlaceholder ? <TextInput
              value={query} onChangeText={setQuery} placeholder={searchPlaceholder} placeholderTextColor={colors.secondary}
              autoCorrect={false} autoCapitalize="none" accessibilityLabel={searchPlaceholder} clearButtonMode="while-editing"
              style={[s.search, { backgroundColor: colors.input, borderColor: colors.border, color: colors.text }]} /> : null}
            {full ? <Text style={[s.note, { color: colors.warning }]}>You can choose up to {max} at a time.</Text> : null}
            {options.length === 0
              ? <Text style={[s.empty, { color: colors.secondary }]}>{emptyMessage}</Text>
              : shown.length === 0
                ? <Text style={[s.empty, { color: colors.secondary }]}>{noMatchMessage ?? `Nothing matches “${query.trim()}”.`}</Text>
                : <FlatList
                  data={shown}
                  keyExtractor={option => option.value}
                  keyboardShouldPersistTaps="handled"
                  initialNumToRender={20}
                  renderItem={({ item }) => {
                    const ticked = item.locked || chosen.has(item.value);
                    const unavailable = item.locked || (!ticked && full);
                    return <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: ticked, disabled: unavailable }}
                      accessibilityLabel={item.hint ? `${item.label}. ${item.hint}` : item.label}
                      disabled={unavailable}
                      onPress={() => toggle(item.value)}
                      style={({ pressed }) => [s.option, { borderColor: colors.border, backgroundColor: ticked && !item.locked ? colors.softPrimary : 'transparent', opacity: unavailable && !item.locked ? .45 : pressed ? .82 : 1 }]}>
                      <Ionicons name={ticked ? 'checkbox' : 'square-outline'} size={22} color={item.locked ? colors.secondary : ticked ? colors.primary : colors.secondary}
                        accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[s.optionLabel, { color: item.locked ? colors.secondary : colors.text, fontWeight: ticked && !item.locked ? '700' : '500' }]}>{item.label}</Text>
                        {item.hint ? <Text style={{ color: colors.secondary }}>{item.hint}</Text> : null}
                      </View>
                    </Pressable>;
                  }}
                />}
          </Pressable>
        </SafeAreaView>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  field: { gap: 7 },
  label: { fontSize: typography.label, fontWeight: '700' },
  control: { minHeight: 50, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { flex: 1, fontSize: 16 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  // The sheet uses the raised card colour and a top edge, so it stands out from the dimmed page in dark mode too.
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '85%', borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1 },
  sheetInner: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, flexShrink: 1 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
  sheetTitle: { fontWeight: '800', fontSize: 18, flex: 1 },
  done: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  search: { minHeight: 46, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, fontSize: 16, marginBottom: 8 },
  note: { paddingBottom: 6 },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 10 },
  optionLabel: { fontSize: 16 },
  empty: { paddingVertical: 16, lineHeight: 20 },
});
