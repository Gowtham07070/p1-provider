import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { AreaSearch } from '@/components/AreaSearch';
import type { MultiSelectOption } from '@/components/common/MultiSelectField';
import { useAuth } from '@/providers/AuthProvider';
import { ApiError, friendlyError } from '@/services/api';
import { providerManagement } from '@/services/provider-management';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import {
  OTHER_AREA, areaOptions, areaRequest, chosenArea, isAreaListed, servedAreaLabel, suggestionsFor,
  type AreaCatalog,
} from '@/services/area-choice.mjs';
import { Banner, Button, Group, Icon, type, useTokens } from '@/ui';
import { splitSavedAddress } from '@/services/business-location.mjs';

type Area = NonNullable<ProviderSelf['areas']>[number];
/** The add button's label and state, for a screen that shows it in its own bottom bar. */
export type AreaAction = { label: string; disabled: boolean; busy: boolean; onPress: () => void };
/** How many saved-area chips show before "+N more". */
const COLLAPSED_AREAS = 8;
/** A served area as a short chip label: just its name ("Koramangala"), or "All of Bengaluru". */
const shortAreaLabel = (area: { city: string; locality?: string | null }) => area.locality?.trim() || `All of ${area.city}`;
/** The most areas added in one go; each is its own request. */
const MAX_AREAS_AT_ONCE = 50;
/** The HTTP status of a failed request: the client turns errors into ApiError, which carries it as `status`. */
const statusOf = (cause: unknown) => (cause instanceof ApiError ? cause.status : undefined);

/**
 * The areas where customers can find this business: the ones it serves now (each can be removed), one-tap suggestions, and a search
 * (AreaSearch, a page of its own so its results have the room above the keyboard) to tick several more at once or type in one that is not listed.
 */
export function ServiceAreas({ profile, onProfile, disabled, onAddAction, onSaved }: {
  profile: ProviderSelf; onProfile: (next: ProviderSelf) => void; disabled?: boolean;
  /** When given, the "Add" button is reported here (for a fixed bottom bar) instead of shown in the list. */
  onAddAction?: (action: AreaAction) => void;
  /** Called once every picked area has been saved (not after a partial failure). */
  onSaved?: () => void;
}) {
  const t = useTokens();
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<AreaCatalog>();
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [areaChoices, setAreaChoices] = useState<string[]>([]);
  // The search page: closed, finding a listed area, or typing in one that is not listed.
  const [finding, setFinding] = useState<'search' | 'new' | null>(null);
  const [error, setError] = useState('');
  // With many areas, only the first few chips show until "+N more" is tapped.
  const [showAll, setShowAll] = useState(false);
  const [showAllPicked, setShowAllPicked] = useState(false);
  // What just changed ("Added Koramangala"), so each save is confirmed without a pop-up.
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const accountRef = useRef(user?.id);
  accountRef.current = user?.id;
  const locked = busy || !!disabled;

  // The area list loads on its own, so a failure here leaves the rest of the screen usable.
  useEffect(() => {
    const controller = new AbortController();
    setCatalogError('');
    providerManagement.areaCatalog(controller.signal)
      .then(next => { if (!controller.signal.aborted) setCatalog(next); })
      .catch(cause => { if (!controller.signal.aborted) setCatalogError(friendlyError(cause)); });
    return () => controller.abort();
  }, [catalogAttempt]);

  /** The listed areas (and the whole city) as ticks; ones the business already serves show ticked and cannot be added again. */
  const areaList = useMemo(() => areaOptions(catalog).filter(option => option.value !== OTHER_AREA).map(option => {
    const listed = isAreaListed(profile.areas, chosenArea({ choice: option.value, catalog, name: '', pincode: '' }));
    const entry: MultiSelectOption = listed ? { ...option, always: false, locked: true, hint: 'Already in your areas' } : { ...option, always: false };
    return entry;
  }), [catalog, profile.areas]);
  const pendingAreas = areaChoices.filter(value => areaList.some(option => option.value === value && !option.locked));
  const labelOf = (value: string) => areaList.find(option => option.value === value)?.label ?? value;
  const served = profile.areas ?? [];

  /** Adds each ticked area in turn, by its id. An area Keystone says is already listed counts as done. */
  const addChosenAreas = async () => {
    if (!catalog || !pendingAreas.length || savingRef.current) return;
    const owner = user?.id;
    savingRef.current = true; setBusy(true); setError(''); setNotice('');
    const added: Area[] = [], done: string[] = [], failed: string[] = [];
    let refresh = false;
    try {
      for (const [index, choice] of pendingAreas.entries()) {
        if (accountRef.current !== owner) return;
        setProgress(`Saving area ${index + 1} of ${pendingAreas.length}…`);
        const body = areaRequest({ choice, catalog, name: '', pincode: '' });
        if (!body) continue;
        try { added.push(await providerManagement.addArea(profile.id, body)); done.push(choice); }
        catch (cause) {
          if (statusOf(cause) === 409) { done.push(choice); refresh = true; }
          else failed.push(`${labelOf(choice)}: ${friendlyError(cause)}`);
        }
      }
      if (accountRef.current !== owner) return;
      onProfile({ ...profile, areas: [...served, ...added] });
      setAreaChoices(previous => previous.filter(value => !done.includes(value)));
      if (refresh) void providerProfile.mine().then(next => { if (accountRef.current === owner) onProfile(next); }).catch(() => undefined);
      if (failed.length) setError(`${done.length} of ${pendingAreas.length} added. Not added — ${failed.join('; ')}`);
      else if (done.length) { setNotice(done.length === 1 ? `Saved ${labelOf(done[0])}` : `Saved ${done.length} areas`); onSaved?.(); }
    } finally { savingRef.current = false; setBusy(false); setProgress(''); }
  };

  // The save button: always there, greyed out until areas are picked. Reported to the screen's bottom bar when it asks for it.
  const addLabel = busy && progress.startsWith('Saving') ? progress
    : pendingAreas.length === 1 && catalog && pendingAreas[0] === catalog.wholeCityId ? `Save all of ${catalog.city}`
    : pendingAreas.length > 1 ? `Save ${pendingAreas.length} areas` : pendingAreas.length === 1 ? 'Save 1 area' : 'Save areas';
  const addDisabled = locked || !catalog || !pendingAreas.length;
  const addBusy = busy && progress.startsWith('Saving');
  const addRef = useRef(addChosenAreas);
  addRef.current = addChosenAreas;
  useEffect(() => {
    onAddAction?.({ label: addLabel, disabled: addDisabled, busy: addBusy, onPress: () => void addRef.current() });
  }, [onAddAction, addLabel, addDisabled, addBusy]);

  /** Saves an area that is not listed, from its typed name and pincode. Resolves to what went wrong, or null once saved. */
  const addOtherArea = async (areaName: string, pincode: string): Promise<string | null> => {
    const input = { choice: OTHER_AREA, catalog, name: areaName, pincode };
    const body = areaRequest(input);
    if (!body || savingRef.current) return 'That area could not be saved. Check it and try again.';
    if (isAreaListed(profile.areas, chosenArea(input))) return 'This area is already listed for your business.';
    const owner = user?.id;
    savingRef.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const added = await providerManagement.addArea(profile.id, body);
      if (accountRef.current !== owner) return null;
      onProfile({ ...profile, areas: [...served, added] });
      setNotice(`Saved ${servedAreaLabel(added)}`);
      // Areas picked but not saved yet keep the screen open, so they are not lost.
      if (!pendingAreas.length) onSaved?.();
      return null;
    } catch (cause) { return friendlyError(cause); }
    finally { savingRef.current = false; setBusy(false); }
  };

  const removeArea = (area: Area) => Alert.alert('Remove this area?', `${servedAreaLabel(area)} will no longer be listed as an area you serve.`, [
    { text: 'Keep', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => void (async () => {
      if (savingRef.current) return;
      savingRef.current = true; setBusy(true); setError(''); setNotice('');
      try {
        await providerManagement.removeArea(profile.id, area.id);
        if (accountRef.current !== user?.id) return;
        onProfile({ ...profile, areas: served.filter(item => item.id !== area.id) });
        setNotice(`Removed ${servedAreaLabel(area)}`);
      } catch (cause) { setError(friendlyError(cause)); }
      finally { savingRef.current = false; setBusy(false); }
    })() },
  ]);

  // Picking: tap a suggestion, a search result or "all of the city" to tick it; tap again to untick. Nothing saves until Save.
  const toggle = (value: string) => setAreaChoices(previous => (previous.includes(value) ? previous.filter(item => item !== value)
    : previous.length >= MAX_AREAS_AT_ONCE ? previous : [...previous, value]));
  const picked = (value: string) => areaChoices.includes(value);
  const homePincode = splitSavedAddress(profile.address).pincode;
  // Suggestions grow with each pick: right after a picked area come the areas next to it (its blocks, neighbours, same pincode).
  const nearby = useMemo(() => suggestionsFor(catalog, homePincode, profile.areas, areaChoices), [catalog, homePincode, profile.areas, areaChoices]);
  const wholeCity = catalog ? areaList.find(option => option.value === catalog.wholeCityId) : undefined;
  const cityOn = !!wholeCity && (!!wholeCity.locked || picked(wholeCity.value));
  const singleAreas = useMemo(() => areaList.filter(option => option.value !== catalog?.wholeCityId), [areaList, catalog]);
  const suggestions = useMemo(() => nearby.flatMap(area => singleAreas.find(option => option.value === area.id) ?? []), [nearby, singleAreas]);

  return (
    <View style={{ gap: 14 }}>
      {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}
      {notice ? <Banner tone="ok" icon="check">{notice}</Banner> : null}

      {/* 1. What the business serves now. */}
      <Text style={[type.sub, styles.label, { color: t.ink, marginTop: 8 }]}>Your areas{served.length ? ` (${served.length})` : ''}</Text>
      {served.length ? (
        // Compact chips (the area's name only, so two or three fit a row); past COLLAPSED_AREAS, a "+N more" chip opens the rest.
        <View style={styles.chips}>
          {(showAll ? served : served.slice(0, COLLAPSED_AREAS)).map(area => (
            <View key={area.id} style={[styles.chip, styles.compact, { backgroundColor: t.tint }]}>
              <Text numberOfLines={1} style={[type.sub, { color: t.ink, fontWeight: '500', flexShrink: 1 }]}>{shortAreaLabel(area)}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${servedAreaLabel(area)}`} hitSlop={10} disabled={locked} onPress={() => removeArea(area)}
                style={({ pressed }) => [styles.remove, { backgroundColor: pressed ? t.press : 'transparent', opacity: locked ? 0.5 : 1 }]}>
                <Icon name="x" size={13} color={t.secondary} strokeWidth={2.2} />
              </Pressable>
            </View>
          ))}
          {served.length > COLLAPSED_AREAS ? (
            <Pressable accessibilityRole="button" accessibilityLabel={showAll ? 'Show fewer areas' : `Show all ${served.length} areas`} onPress={() => setShowAll(v => !v)}
              style={({ pressed }) => [styles.chip, styles.compact, styles.more, { borderColor: t.controlEdge, backgroundColor: pressed ? t.press : t.surface }]}>
              <Text style={[type.sub, { color: t.link, fontWeight: '600' }]}>{showAll ? 'Show less' : `+${served.length - COLLAPSED_AREAS} more`}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        // A quiet empty state, not an alarm: one line, with the next step right below it.
        <View style={[styles.empty, { borderColor: t.controlEdge }]}>
          <Icon name="pin" size={18} color={t.warning} />
          <Text style={[type.sub, { color: t.secondary, flex: 1 }]}>No areas yet. Customers find you only in the areas you add below.</Text>
        </View>
      )}

      {catalogError ? (
        <Banner tone="warn" icon="alert" title="Couldn’t load the list of areas" action={<Button label="Try again" size="sm" variant="secondary" onPress={() => setCatalogAttempt(n => n + 1)} />}>{catalogError}</Banner>
      ) : !catalog ? (
        <Text style={[type.sub, { color: t.secondary }]}>Loading areas…</Text>
      ) : (
        <>
          {/* 2. Find more: the whole city, the search page, or one-tap suggestions. */}
          <Text style={[type.sub, styles.label, { color: t.ink, marginTop: 6 }]}>Add areas</Text>
          {/* The whole city is a setting, so it is a switch, kept at the top of "Add areas". When it is on, single areas are not needed. */}
          {wholeCity ? (
            <Group>
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: cityOn, disabled: !!wholeCity.locked || locked }}
                accessibilityLabel={`Serve all of ${catalog.city}`} disabled={!!wholeCity.locked || locked} onPress={() => toggle(wholeCity.value)}>
                {({ pressed }) => (
                  <View style={[styles.result, { paddingVertical: 13 }, pressed && { backgroundColor: t.press }]}>
                    <View style={[styles.cityIcon, { backgroundColor: t.tint }]}><Icon name="globe" size={18} color={t.link} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={[type.bodyStrong, { color: t.ink }]}>Serve all of {catalog.city}</Text>
                      <Text style={[type.sub, { color: t.secondary, marginTop: 1 }]}>{wholeCity.locked ? 'On: in your areas' : 'Customers anywhere in the city'}</Text>
                    </View>
                    <Switch on={cityOn} />
                  </View>
                )}
              </Pressable>
            </Group>
          ) : null}
          {cityOn ? (
            <Text style={[type.sub, { color: t.secondary }]}>
              {wholeCity?.locked ? `You serve all of ${catalog.city}, so customers anywhere in the city can find you.` : `Save to serve all of ${catalog.city}. You won’t need to pick single areas.`}
            </Text>
          ) : <>
          {/* Looks like a search box, opens the search page: typing here would put the results behind the keyboard. */}
          <Pressable accessibilityRole="search" accessibilityLabel="Search area or pincode" disabled={locked} onPress={() => setFinding('search')}
            style={({ pressed }) => [styles.searchBox, { borderColor: t.controlEdge, backgroundColor: pressed ? t.press : t.surface, opacity: locked ? 0.5 : 1 }]}>
            <Icon name="search" size={20} color={t.tertiary} />
            <Text style={[type.body, { fontSize: 17, color: t.tertiary }]}>Search area or pincode</Text>
          </Pressable>
          {/* 3. One-tap suggestions: areas sharing the business's pincode, then popular areas; each pick adds the areas next to it. */}
          {nearby.length ? (
            <View style={{ gap: 8 }}>
              <Text style={[type.foot, { color: t.secondary, fontWeight: '600' }]}>{areaChoices.length ? 'Suggested for you · tap more nearby' : 'Suggested for you'}</Text>
              <View style={styles.chips}>
                {nearby.map(area => {
                  const on = picked(area.id);
                  return (
                    <Pressable key={area.id} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: locked }} accessibilityLabel={`${area.name}, ${area.pincode}`}
                      disabled={locked} onPress={() => toggle(area.id)}
                      style={({ pressed }) => [styles.suggest, { borderColor: on ? t.link : t.controlEdge, backgroundColor: on ? t.tint : pressed ? t.press : t.surface }]}>
                      <Icon name={on ? 'check' : 'plus'} size={14} color={on ? t.link : t.secondary} strokeWidth={2.4} />
                      <Text numberOfLines={1} style={[type.sub, { color: on ? t.link : t.ink, fontWeight: on ? '600' : '500' }]}>{area.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          </>}

          {/* 5. What is picked but not saved yet (untick with ✕); Save is in the bar at the bottom. */}
          {pendingAreas.length ? (
            <View style={{ gap: 8 }}>
              <Text style={[type.foot, { color: t.secondary, fontWeight: '600' }]}>Selected, not saved yet ({pendingAreas.length})</Text>
              <View style={styles.chips}>
                {(showAllPicked ? pendingAreas : pendingAreas.slice(0, COLLAPSED_AREAS)).map(value => (
                  <View key={value} style={[styles.chip, styles.compact, styles.pending, { borderColor: t.link, backgroundColor: t.surface }]}>
                    <Text numberOfLines={1} style={[type.sub, { color: t.link, fontWeight: '600', flexShrink: 1 }]}>{labelOf(value).split(' · ')[0]}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Untick ${labelOf(value)}`} hitSlop={10} disabled={locked}
                      onPress={() => setAreaChoices(previous => previous.filter(item => item !== value))}
                      style={({ pressed }) => [styles.remove, { backgroundColor: pressed ? t.press : 'transparent', opacity: locked ? 0.5 : 1 }]}>
                      <Icon name="x" size={13} color={t.link} strokeWidth={2.2} />
                    </Pressable>
                  </View>
                ))}
                {pendingAreas.length > COLLAPSED_AREAS ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={showAllPicked ? 'Show fewer' : `Show all ${pendingAreas.length} selected`} onPress={() => setShowAllPicked(v => !v)}
                    style={({ pressed }) => [styles.chip, styles.compact, styles.more, { borderColor: t.controlEdge, backgroundColor: pressed ? t.press : t.surface }]}>
                    <Text style={[type.sub, { color: t.link, fontWeight: '600' }]}>{showAllPicked ? 'Show less' : `+${pendingAreas.length - COLLAPSED_AREAS} more`}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
          {onAddAction ? null : (
            <Button label={addLabel} icon="check" busy={addBusy} disabled={addDisabled} onPress={() => void addChosenAreas()} />
          )}

          {/* 6. An area that is not in the list (not needed while the whole city is on). */}
          {cityOn ? null : <Pressable accessibilityRole="button" hitSlop={8} disabled={locked} onPress={() => setFinding('new')}>
            <Text style={[type.sub, { color: t.link, fontWeight: '600' }]}>Can’t find your area? Add it by name and pincode</Text>
          </Pressable>}
          <AreaSearch visible={finding !== null} startWithNew={finding === 'new'} options={singleAreas} suggestions={suggestions} picked={pendingAreas}
            onToggle={toggle} onSave={() => void addChosenAreas()} onAddNew={addOtherArea} onClose={() => setFinding(null)} />
        </>
      )}
    </View>
  );
}

/** A small on/off switch, drawn to match the app (the row around it is the control). */
function Switch({ on }: { on: boolean }) {
  const t = useTokens();
  return (
    <View style={[styles.switch, { backgroundColor: on ? t.link : t.controlEdge }]}>
      <View style={[styles.knob, { alignSelf: on ? 'flex-end' : 'flex-start' }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', minHeight: 36, paddingLeft: 11, paddingRight: 4, borderRadius: 18 },
  remove: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  // A picked-but-unsaved area: outlined, so it reads differently from an area already saved.
  pending: { borderWidth: 1.5, borderStyle: 'dashed' },
  // A smaller chip for saved areas, so several fit on a row.
  compact: { minHeight: 32, paddingLeft: 12, paddingRight: 2, borderRadius: 16, gap: 2 },
  more: { borderWidth: 1, paddingRight: 12 },
  label: { fontWeight: '600' },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed' },
  cityIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  switch: { width: 44, height: 26, borderRadius: 13, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF' },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10, paddingHorizontal: 14 },
  // The same shape as a Field.
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1 },
});
