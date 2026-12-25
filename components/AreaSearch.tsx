import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MultiSelectOption } from '@/components/common/MultiSelectField';
import { CUSTOM_AREA_NAME, areaNameProblem, newAreaFrom, pincodeDigits, pincodeProblem } from '@/services/area-choice.mjs';
import { filterOptions } from '@/services/option-filter.mjs';
import { Banner, Button, Field, Icon, type, useTokens } from '@/ui';
import { footerBottomPadding, keyboardBehavior, useKeyboardVisible } from '@/ui/keyboard';
import { reduceMotion } from '@/ui/motion';

type Props = {
  /** Every single area (not the whole city); ones already served are `locked`. */
  options: readonly MultiSelectOption[];
  /** Shown before anything is typed. */
  suggestions: readonly MultiSelectOption[];
  picked: readonly string[];
  onToggle: (value: string) => void;
  onSave: () => void;
  /** Saves an area that is not in the list. Resolves to what went wrong, or null once it is saved. */
  onAddNew: (name: string, pincode: string) => Promise<string | null>;
  onClose: () => void;
  /** Open on "Add your area" instead of the search. */
  startWithNew?: boolean;
};

/**
 * Finding areas, on a page of its own. Typing happens at the very top, so with the keyboard open everything below it, down to the Save bar
 * resting on the keyboard, is results. (Inside the service areas page the box sat so low that its results were behind the keyboard.)
 * Picks are shared with the page underneath, so going back keeps them.
 */
export function AreaSearch({ visible, ...props }: Props & { visible: boolean }) {
  return (
    <Modal visible={visible} animationType={reduceMotion() ? 'none' : 'slide'} statusBarTranslucent navigationBarTranslucent onRequestClose={props.onClose}>
      <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={{ flex: 1 }}>
        {/* Mounted with the page, so every visit starts with an empty search. */}
        <AreaSearchPage {...props} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

function AreaSearchPage({ options, suggestions, picked, onToggle, onSave, onAddNew, onClose, startWithNew }: Props) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(!!startWithNew);
  const [name, setName] = useState('');
  const [pincode, setPincode] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const pincodeInput = useRef<ComponentRef<typeof TextInput>>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Android ignores focus asked for while the page is still sliding in, so the keyboard is opened just after.
  useEffect(() => {
    const id = setTimeout(() => (adding ? (name ? pincodeInput : nameInput) : searchInput).current?.focus(), 300);
    return () => clearTimeout(id);
    // Only when the page opens or switches between searching and adding, never while a name is being typed.
  }, [adding]); // eslint-disable-line react-hooks/exhaustive-deps

  const typed = query.trim();
  const rows = typed ? filterOptions(options, query) as MultiSelectOption[] : suggestions;
  const nameProblem = areaNameProblem(name), codeProblem = pincodeProblem(pincode);

  const close = () => { if (!busy) { Keyboard.dismiss(); onClose(); } };
  const startAdding = () => { const next = newAreaFrom(query); setName(next.name); setPincode(next.pincode); setTried(false); setError(''); setAdding(true); };
  const back = () => { if (busy) return; if (adding && !startWithNew) setAdding(false); else close(); };
  const addNew = async () => {
    setTried(true);
    if (busy || nameProblem || codeProblem) return;
    setBusy(true); setError('');
    const problem = await onAddNew(name, pincode);
    if (!alive.current) return;
    setBusy(false);
    if (problem) setError(problem); else { Keyboard.dismiss(); onClose(); }
  };

  const bar = [styles.bar, { borderTopColor: t.separator, backgroundColor: t.foundation,
    paddingBottom: footerBottomPadding({ platform: Platform.OS, keyboardVisible, safeBottom: insets.bottom, minimum: 34, compact: 12 }) }];
  const backButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} onPress={back} style={({ pressed }) => [styles.back, pressed && { backgroundColor: t.press }]}>
      <Icon name="back" size={24} color={t.link} strokeWidth={2.2} />
    </Pressable>
  );

  if (adding) return (
    <View style={[styles.page, { backgroundColor: t.foundation, paddingTop: insets.top }]}>
      <View style={styles.top}>
        {backButton}
        <Text accessibilityRole="header" style={[type.section, { color: t.ink, flex: 1 }]}>Add your area</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}
        <Field ref={nameInput} label="Area name" placeholder="For example, Kodichikkanahalli" value={name} editable={!busy} maxLength={CUSTOM_AREA_NAME.max}
          autoCapitalize="words" autoCorrect={false} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => pincodeInput.current?.focus()}
          error={tried ? nameProblem ?? undefined : undefined} onChangeText={text => { setName(text); setError(''); }} />
        <Field ref={pincodeInput} label="Pincode" placeholder="6 digits, like 560076" value={pincode} editable={!busy} maxLength={6} keyboardType="number-pad"
          error={tried ? codeProblem ?? undefined : undefined} onChangeText={text => { setPincode(pincodeDigits(text)); setError(''); }} />
      </ScrollView>
      <View style={bar}>
        <Button label={busy ? 'Saving…' : 'Save area'} icon="check" busy={busy} disabled={busy || !name.trim() || pincode.length !== 6} onPress={() => void addNew()} />
      </View>
    </View>
  );

  return (
    <View style={[styles.page, { backgroundColor: t.foundation, paddingTop: insets.top }]}>
      <View style={styles.top}>
        {backButton}
        <View style={{ flex: 1 }}>
          <Field ref={searchInput} label="Search areas" hideLabel leadingIcon="search" value={query} onChangeText={setQuery} placeholder="Search area or pincode"
            autoCorrect={false} autoCapitalize="none" returnKeyType="search" submitBehavior="blurAndSubmit"
            trailing={query ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} onPress={() => { setQuery(''); searchInput.current?.focus(); }}>
                <Icon name="x" size={16} color={t.secondary} strokeWidth={2.4} />
              </Pressable>
            ) : undefined} />
        </View>
      </View>
      <FlatList
        data={rows}
        extraData={picked}
        keyExtractor={option => option.value}
        // The first tap on a row ticks it (it does not just close the keyboard); dragging the list puts the keyboard away for more room.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 12 }}
        ListHeaderComponent={typed
          ? rows.length ? undefined : <Text style={[type.sub, styles.note, { color: t.secondary }]}>No area matches “{typed}”.</Text>
          : rows.length ? <Text style={[type.foot, styles.note, { color: t.secondary, fontWeight: '600' }]}>Suggested for you</Text> : undefined}
        renderItem={({ item }) => {
          const on = !!item.locked || picked.includes(item.value);
          const [area, code] = item.label.split(' · ');
          return (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !!item.locked }} disabled={item.locked}
              accessibilityLabel={item.locked ? `${item.label}, already in your areas` : item.label} onPress={() => onToggle(item.value)}
              style={({ pressed }) => [styles.row, { borderBottomColor: t.separator, backgroundColor: pressed ? t.press : 'transparent' }]}>
              <AreaTick on={on} muted={!!item.locked} />
              <Text numberOfLines={1} style={[type.body, { color: item.locked ? t.tertiary : t.ink, flex: 1, fontWeight: on && !item.locked ? '600' : '400' }]}>{area}</Text>
              <Text style={[type.sub, { color: t.tertiary }]}>{item.locked ? 'Added' : code}</Text>
            </Pressable>
          );
        }}
        ListFooterComponent={typed ? (
          <Pressable accessibilityRole="button" onPress={startAdding} style={({ pressed }) => [styles.row, { borderBottomColor: 'transparent', backgroundColor: pressed ? t.press : 'transparent' }]}>
            <View style={[styles.addIcon, { backgroundColor: t.tint }]}><Icon name="plus" size={14} color={t.link} strokeWidth={2.6} /></View>
            <Text numberOfLines={1} style={[type.body, { color: t.link, fontWeight: '600', flex: 1 }]}>{rows.length ? 'Not listed? Add your area' : `Add “${typed}” as your area`}</Text>
          </Pressable>
        ) : undefined}
      />
      <View style={bar}>
        <Button label={picked.length > 1 ? `Save ${picked.length} areas` : picked.length ? 'Save 1 area' : 'Save areas'} icon="check" disabled={!picked.length}
          onPress={() => { Keyboard.dismiss(); onClose(); onSave(); }} />
      </View>
    </View>
  );
}

/** A round tick box: filled when on, muted when it marks something already saved. */
function AreaTick({ on, muted }: { on: boolean; muted?: boolean }) {
  const t = useTokens();
  return (
    <View style={[styles.tick, on ? { backgroundColor: muted ? t.tertiary : t.link, borderColor: muted ? t.tertiary : t.link } : { borderColor: t.controlEdge }]}>
      {on ? <Icon name="check" size={13} color={t.onLink} strokeWidth={2.6} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 20, paddingTop: 8, paddingBottom: 10, minHeight: 70 },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  note: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  addIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bar: { paddingTop: 12, paddingHorizontal: 20, borderTopWidth: 1 },
});
