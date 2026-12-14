import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, typography, useTheme } from '@/constants/theme';

export type SelectOption = { value: string; label: string; hint?: string };

/**
 * A dropdown: a field showing the current choice that opens a full list in a sheet. Used where a list is too long to lay out on the screen.
 */
export function SelectField({ label, placeholder = 'Choose…', options, value, onChange, disabled = false, emptyMessage = 'Nothing to choose from yet.' }: {
  label: string;
  placeholder?: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  emptyMessage?: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find(option => option.value === value);
  const choose = (next: string) => { setOpen(false); if (next !== value) onChange(next); };
  return <View style={s.field}>
    <Text style={[s.label, { color: colors.text }]}>{label}</Text>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${current ? current.label : 'not chosen'}`}
      accessibilityHint="Opens the list of choices"
      accessibilityState={{ disabled, expanded: open }}
      disabled={disabled}
      onPress={() => setOpen(true)}
      style={({ pressed }) => [s.control, { backgroundColor: colors.input, borderColor: open ? colors.primary : colors.border, opacity: disabled ? .45 : pressed ? .82 : 1 }]}>
      <Text numberOfLines={1} style={[s.value, { color: current ? colors.text : colors.secondary }]}>{current ? current.label : placeholder}</Text>
      <Ionicons name="chevron-down" size={18} color={colors.secondary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <Pressable accessibilityLabel="Close the list" style={s.backdrop} onPress={() => setOpen(false)}>
        <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: colors.background }]}>
          {/* Taps inside the sheet must not reach the backdrop, which closes it. */}
          <Pressable accessible={false} onPress={() => undefined} style={s.sheetInner}>
            <View style={s.sheetHeader}>
              <Text accessibilityRole="header" style={[s.sheetTitle, { color: colors.text }]}>{label}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setOpen(false)} hitSlop={10} style={s.close}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>
            {options.length === 0
              ? <Text style={[s.empty, { color: colors.secondary }]}>{emptyMessage}</Text>
              : <FlatList
                data={options}
                keyExtractor={option => option.value}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => {
                  const selected = item.value === value;
                  return <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={item.hint ? `${item.label}. ${item.hint}` : item.label}
                    onPress={() => choose(item.value)}
                    style={({ pressed }) => [s.option, { borderColor: colors.border, backgroundColor: selected ? colors.input : 'transparent', opacity: pressed ? .82 : 1 }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[s.optionLabel, { color: colors.text, fontWeight: selected ? '800' : '500' }]}>{item.label}</Text>
                      {item.hint ? <Text style={{ color: colors.secondary }}>{item.hint}</Text> : null}
                    </View>
                    {selected ? <Ionicons name="checkmark" size={20} color={colors.primary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
                  </Pressable>;
                }}
              />}
          </Pressable>
        </SafeAreaView>
      </Pressable>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  field: { gap: 7 },
  label: { fontSize: typography.label, fontWeight: '700' },
  control: { minHeight: 50, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { flex: 1, fontSize: 16 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '75%' },
  sheetInner: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, flexShrink: 1 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
  sheetTitle: { fontWeight: '800', fontSize: 18 },
  close: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  option: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderRadius: 10 },
  optionLabel: { fontSize: 16 },
  empty: { paddingVertical: 16, lineHeight: 20 },
});
