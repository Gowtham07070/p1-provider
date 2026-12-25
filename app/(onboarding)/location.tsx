import * as Location from 'expo-location';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Animated, BackHandler, Easing, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Loading } from '@/components/common/UI';
import { ServiceAreas, type AreaAction } from '@/components/ServiceAreas';
import { Banner, Button, Cell, Field, Group, Icon, Screen, Segmented, type, useTokens, LoadError } from '@/ui';
import { reduceMotion } from '@/ui/motion';
import { selectionTick } from '@/ui/haptics';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { validLocationInput } from '@/services/provider-readiness.mjs';
import { areaFromGeocode, geocodeQuery, joinAddress, locationProblems, placeLine, splitSavedAddress, type LocationFields } from '@/services/business-location.mjs';

import { isOfflineError } from '@/services/network';
type Coordinates = { latitude: number; longitude: number };
/** Where the map pin came from: the saved profile, the phone's location just now, or nowhere yet. */
type PinSource = 'saved' | 'phone' | null;

const blank: LocationFields = { address: '', city: '', pincode: '' };
const fieldsFrom = (profile: ProviderSelf): LocationFields => {
  const { address, pincode } = splitSavedAddress(profile.address);
  return { address, city: profile.city || profile.areas?.[0]?.city || '', pincode: pincode || profile.areas?.[0]?.pincode || '' };
};
const same = (a: LocationFields, b: LocationFields) => a.address.trim() === b.address.trim() && a.city.trim() === b.city.trim() && a.pincode.trim() === b.pincode.trim();

/**
 * Location and service areas (v2): where the business is based and where customers can find it, on one screen.
 * - Business address: the partner sees an address, city and pincode, never coordinates. "Use my current location" asks for permission
 *   once, reads the phone's position a single time (no tracking) and fills in the address it finds there; a typed address is looked
 *   up on the map when they tap Update address. Updating keeps the partner here, with a confirmation.
 * - Where customers can find you: the areas the business serves, added and removed straight away (see ServiceAreas).
 */
type Step = 'address' | 'areas';
const STEP_ORDER: readonly Step[] = ['address', 'areas'];

export default function BusinessLocation() {
  // Two steps on one screen: 1. Address, 2. Service areas. The setup checklist can open straight on step 2 (?step=areas).
  const params = useLocalSearchParams<{ step?: string }>();
  const [step, setStep] = useState<Step>(params.step === 'areas' ? 'areas' : 'address');
  // The two steps are side-by-side pages: swipe between them, or use the switch, Next and Back (which slide the pages).
  const { width } = useWindowDimensions();
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownStep = useRef<Step>(step);
  const [heights, setHeights] = useState<Record<Step, number>>({ address: 0, areas: 0 });
  // The service areas step's add button lives in the bottom bar; ServiceAreas tells us its label and state.
  const [areaAction, setAreaAction] = useState<AreaAction>();
  // True only while a finger is swiping the pages (and their glide after it). A slide started by the switch, Next or Back is not a
  // swipe: reading its in-between positions flipped the step back and forth, so the switch animated twice.
  const swiping = useRef(false);
  const goTo = (next: Step, animated = !reduceMotion()) => {
    swiping.current = false;
    shownStep.current = next;
    setStep(next);
    pager.current?.scrollTo({ x: STEP_ORDER.indexOf(next) * width, animated });
  };
  const onSwipe = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!swiping.current) return;
    const next = STEP_ORDER[Math.round(event.nativeEvent.contentOffset.x / width)];
    if (!next || next === shownStep.current) return;
    shownStep.current = next;
    selectionTick();
    setStep(next);
  };
  const measure = (page: Step) => (event: { nativeEvent: { layout: { height: number } } }) => {
    const height = Math.ceil(event.nativeEvent.layout.height);
    setHeights(current => (current[page] === height ? current : { ...current, [page]: height }));
  };
  const t = useTokens();
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProviderSelf>();
  const [fields, setFields] = useState<LocationFields>(blank);
  const [saved, setSaved] = useState<LocationFields>(blank);
  const [pin, setPin] = useState<Coordinates | null>(null);
  const [pinSource, setPinSource] = useState<PinSource>(null);
  const [touched, setTouched] = useState<Partial<Record<keyof LocationFields, boolean>>>({});
  const [found, setFound] = useState('');
  const [updated, setUpdated] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const pending = useRef(false);
  const ownerRef = useRef(user?.id);
  ownerRef.current = user?.id;

  useFocusEffect(useCallback(() => {
    const abort = new AbortController();
    const owner = user?.id;
    setError(''); setFound(''); setLoading(true);
    if (!owner) { setLoading(false); setError('Sign in as a partner to set your business location.'); return () => abort.abort(); }
    void providerProfile.mine(abort.signal).then(result => {
      if (abort.signal.aborted || ownerRef.current !== owner) return;
      setProfile(result);
      const incoming = fieldsFrom(result);
      setFields(incoming); setSaved(incoming);
      const hasPin = Number.isFinite(result.latitude) && Number.isFinite(result.longitude);
      setPin(hasPin ? { latitude: result.latitude as number, longitude: result.longitude as number } : null);
      setPinSource(hasPin ? 'saved' : null);
    }).catch(cause => { if (!abort.signal.aborted && ownerRef.current === owner) setError(friendlyError(cause)); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [user?.id, reload]));

  const problems = locationProblems(fields);
  const valid = !problems.address && !problems.city && !problems.pincode;
  const changed = !same(fields, saved) || pinSource === 'phone';
  const change = (field: keyof LocationFields) => (value: string) => {
    setFields(current => ({ ...current, [field]: field === 'pincode' ? value.replace(/[^\d]/g, '') : value }));
    setError(''); setUpdated(false);
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(onboarding)'));
  const leave = () => {
    if (busy || locating) return;
    if (!changed) { goBack(); return; }
    Alert.alert('Discard unsaved location changes?', 'Your business location has not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: goBack },
    ]);
  };
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (!changed) return false; leave(); return true; });
    return () => listener.remove();
  }, [changed, busy, locating]));

  /** Reads the phone's position once, after asking, and fills in the address found there. Nothing is sent until Save. */
  const locateMe = async () => {
    if (busy || locating) return;
    setLocating(true); setError(''); setFound(''); setUpdated(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError('Location permission was declined. Type your business address below instead.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const here = { latitude: Number(position.coords.latitude.toFixed(6)), longitude: Number(position.coords.longitude.toFixed(6)) };
      setPin(here); setPinSource('phone');
      let area = blank;
      try { area = areaFromGeocode((await Location.reverseGeocodeAsync(here))[0]); } catch { /* the address is typed instead */ }
      const next = {
        address: area.address || fields.address,
        city: area.city || fields.city,
        pincode: area.pincode || fields.pincode,
      };
      setFields(next);
      setTouched({ address: true, city: true, pincode: true });
      setFound(area.address || area.city || area.pincode
        ? placeLine(next)
        : 'We found where you are but not the address. Type it below.');
    } catch {
      setError('We couldn’t read your phone’s location. Check that location is turned on, or type your address below.');
    } finally { setLocating(false); }
  };

  /** The pin to save: the phone's position, the saved pin if the address did not change, or the typed address looked up on the map. */
  const pinToSave = async (): Promise<Coordinates | null> => {
    if (pin && (pinSource === 'phone' || (pinSource === 'saved' && same(fields, saved)))) return pin;
    try {
      const results = await Location.geocodeAsync(geocodeQuery(fields));
      const first = results.find(r => Number.isFinite(r.latitude) && Number.isFinite(r.longitude));
      return first ? { latitude: Number(first.latitude.toFixed(6)), longitude: Number(first.longitude.toFixed(6)) } : null;
    } catch { return null; }
  };

  const save = async () => {
    setTouched({ address: true, city: true, pincode: true });
    if (pending.current || !profile || loading || locating || !valid || !changed) return;
    pending.current = true; setBusy(true); setError('');
    const owner = user?.id, profileId = profile.id;
    const hasAreas = !!profile.areas?.length;
    try {
      const where = await pinToSave();
      if (!where) {
        setError('We couldn’t find this address on the map. Check the pincode, or tap Use my current location while you’re at your business.');
        return;
      }
      const payload = validLocationInput({ ...where, city: fields.city, address: joinAddress(fields.address, fields.pincode) });
      const updated = await providerProfile.saveLocation(profileId, payload);
      if (ownerRef.current !== owner || updated.id !== profileId) throw new Error('Your account changed while saving. Open Location again and check it.');
      const confirmed = fieldsFrom({ ...profile, ...updated });
      setProfile(current => (current ? { ...current, ...updated } : current));
      setSaved(confirmed); setFields(confirmed); setPin(where); setPinSource('saved');
      setFound(''); setUpdated(true);
      // Once saved (and the confirmation seen): with service areas already set, setup here is complete, so leave the screen;
      // without any, move on to step 2 to add them.
      setTimeout(() => (hasAreas ? goBack() : goTo('areas')), 900);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { pending.current = false; setBusy(false); }
  };


  // What the address's action area shows. It keeps one height whatever it shows, and fades between states, so pressing
  // Update address or Cancel never makes the page below jump.
  const located = pinSource !== null;
  const slot = !located ? 'first' : changed ? 'edit' : updated ? 'updated' : 'saved';
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion()) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [slot, fade]);
  // "Address updated" shows for a moment, then settles to the quiet "Saved to your profile".
  useEffect(() => {
    if (!updated) return undefined;
    const id = setTimeout(() => setUpdated(false), 2500);
    return () => clearTimeout(id);
  }, [updated]);

  if (loading) return <Loading variant="form" label="Loading your location and service areas…" />;
  const show = (field: keyof LocationFields) => (touched[field] ? problems[field] ?? undefined : undefined);
  const locked = busy || locating;

  const areaCount = profile?.areas?.length ?? 0;

  // Step 2 opens once an address is saved: until then its tab is greyed out and the pages do not swipe.
  const STEPS = [
    { value: 'address' as const, label: located ? '1. Address  ✓' : '1. Address' },
    { value: 'areas' as const, label: areaCount ? `2. Areas · ${areaCount}` : '2. Service areas', disabled: !located },
  ];

  // The fixed bar at the bottom: one button per step, never hidden, greyed out until there is something complete to save.
  // Address step: Save address, only once street, city and a 6-digit pincode are all filled in (and differ from what is saved).
  // Service areas step: Save areas, only once areas are picked.
  const canSaveAddress = !!profile && !locked && valid && (!located || changed);
  const footer = step === 'address' ? (
    <Button label={busy ? 'Saving…' : 'Save address'} icon="pin" busy={busy} disabled={!canSaveAddress} onPress={() => void save()} />
  ) : (
    <Button label={areaAction?.label ?? 'Save areas'} icon="check" busy={areaAction?.busy} disabled={!areaAction || areaAction.disabled} onPress={() => areaAction?.onPress()} />
  );

  // The tabs say which step this is, so the header is just the title, with no step-count line and no repeated section heading.
  return <Screen footer={footer} header={{ kind: 'back', backLabel: 'Back', onBack: leave, title: 'Location and service areas' }}>
    <Segmented options={STEPS} value={step} onChange={next => goTo(next)} />
    <View style={{ height: 14 }} />
    {error && !profile && isOfflineError(error) ? <LoadError title="Your details didn’t load" error={error} onRetry={() => setReload(n => n + 1)} />
      : error ? <Banner tone="bad" icon="alert" title="Not updated" action={!profile ? <Button label="Try again" size="sm" variant="secondary" onPress={() => setReload(n => n + 1)} /> : undefined}>{error}</Banner> : null}

    {/* Full-width pages out to the screen edges, swiped sideways; the page in view sets the height. Opening on step 2 starts there. */}
    <ScrollView ref={pager} horizontal pagingEnabled scrollEnabled={located} showsHorizontalScrollIndicator={false} onScroll={onSwipe} scrollEventThrottle={16}
      onScrollBeginDrag={() => { swiping.current = true; }} onMomentumScrollEnd={event => { onSwipe(event); swiping.current = false; }}
      keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -20, height: heights[step] || undefined }} contentContainerStyle={{ alignItems: 'flex-start' }}
      onLayout={() => { if (shownStep.current !== 'address') pager.current?.scrollTo({ x: STEP_ORDER.indexOf(shownStep.current) * width, animated: false }); }}>
    <View style={{ width, paddingHorizontal: 20 }} onLayout={measure('address')}>
      {/* Step 1: where the business is based. */}
      <Text style={[type.sub, { color: t.secondary, marginBottom: 12 }]}>Your business’s own address, not a customer’s venue.</Text>
      <Group>
        <Cell icon="location" title={locating ? 'Finding your location…' : 'Use my current location'}
          sub="Fills in the address from where you are now. Read once, never tracked." chevron={false} onPress={locked ? undefined : () => void locateMe()} />
      </Group>
      {found ? <View style={{ marginTop: 12 }}><Banner tone="ok" icon="pin" title="Location found">{found}. Check the address, then save it.</Banner></View> : null}

      <Field label="Street and area" value={fields.address} onChangeText={change('address')} onBlur={() => setTouched(s => ({ ...s, address: true }))}
        placeholder="12, 3rd Cross, Domlur Layout" multiline lines={2} maxLength={480} editable={!locked} error={show('address')} />
      <View style={styles.pair}>
        <View style={{ flex: 1.4 }}>
          <Field label="City" value={fields.city} onChangeText={change('city')} onBlur={() => setTouched(s => ({ ...s, city: true }))}
            placeholder="Bengaluru" maxLength={120} autoCapitalize="words" editable={!locked} error={show('city')} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Pincode" value={fields.pincode} onChangeText={change('pincode')} onBlur={() => setTouched(s => ({ ...s, pincode: true }))}
            placeholder="560071" keyboardType="number-pad" maxLength={6} editable={!locked} error={show('pincode')} />
        </View>
      </View>
      {/* A one-line confirmation in a space that keeps its height (so nothing jumps). The buttons are in the fixed bar at the bottom. */}
      <Animated.View style={[styles.statusSlot, { opacity: fade }]}>
        {slot === 'saved' || slot === 'updated' ? (
          <View style={styles.status} accessibilityLiveRegion="polite" accessibilityLabel={slot === 'updated' ? 'Address updated' : 'Address saved to your profile'}>
            <View style={[styles.statusIcon, { backgroundColor: t.successBg }]}><Icon name="check" size={15} color={t.success} strokeWidth={2.4} /></View>
            <Text numberOfLines={1} style={[type.sub, { color: t.success, fontWeight: '600', flexShrink: 1 }]}>{slot === 'updated' ? 'Address updated' : 'Address saved'}</Text>
          </View>
        ) : null}
      </Animated.View>
    </View>
    <View style={{ width, paddingHorizontal: 20 }} onLayout={measure('areas')}>
      {/* Step 2: where customers can find and book the business. Areas save as they change. */}
      <Text style={[type.sub, { color: t.secondary, marginBottom: 4 }]}>Where customers can find and book you, once Keystone has verified your business.</Text>
      {/* Saving the picked areas completes this screen (step 2 opens only after an address is saved), so it then closes itself. */}
      {profile ? <ServiceAreas profile={profile} onProfile={setProfile} disabled={locked} onAddAction={setAreaAction} onSaved={() => setTimeout(goBack, 900)} /> : null}
    </View>
    </ScrollView>
  </Screen>;
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 12 },
  // Always this tall, empty or not, so the confirmation appearing never moves anything.
  statusSlot: { minHeight: 28, marginTop: 12, justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 2 },
  statusIcon: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
