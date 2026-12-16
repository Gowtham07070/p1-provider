import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, BackHandler, Text } from 'react-native';
import { Loading } from '@/components/common/UI';
import { Banner, Button, Cell, Field, Group, Screen, SectionHeading, type, useTokens } from '@/ui';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { validLocationInput } from '@/services/provider-readiness.mjs';
import { areaFromGeocode, geocodeQuery, joinAddress, locationProblems, placeLine, splitSavedAddress, type LocationFields } from '@/services/business-location.mjs';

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
 * Business location (v2). The partner sees an address, city and pincode, never coordinates. "Use my current location" asks for
 * permission once, reads the phone's position a single time (no tracking) and fills in the address it finds there. If the partner
 * types the address instead, it is looked up on the map when they save. Saving returns to the setup checklist.
 */
export default function BusinessLocation() {
  const t = useTokens();
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProviderSelf>();
  const [fields, setFields] = useState<LocationFields>(blank);
  const [saved, setSaved] = useState<LocationFields>(blank);
  const [pin, setPin] = useState<Coordinates | null>(null);
  const [pinSource, setPinSource] = useState<PinSource>(null);
  const [touched, setTouched] = useState<Partial<Record<keyof LocationFields, boolean>>>({});
  const [found, setFound] = useState('');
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
    setError('');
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
    setLocating(true); setError(''); setFound('');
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
      setSaved(confirmed); setFields(confirmed); setPin(where); setPinSource('saved');
      goBack();
    } catch (cause) { setError(friendlyError(cause)); }
    finally { pending.current = false; setBusy(false); }
  };

  if (loading) return <Loading variant="form" label="Loading your business location…" />;
  const show = (field: keyof LocationFields) => (touched[field] ? problems[field] ?? undefined : undefined);
  const locked = busy || locating;

  return <Screen
    header={{ kind: 'back', backLabel: 'Setup', onBack: leave, title: 'Business location', sub: 'Where your business is based.' }}
    footer={<Button label={busy ? 'Saving…' : 'Save location to Keystone'} busy={busy} disabled={!profile || locked || !changed || !valid} onPress={() => void save()} />}
  >
    {error ? <Banner tone="bad" icon="alert" title="Location not saved" action={!profile ? <Button label="Try again" size="sm" variant="secondary" onPress={() => setReload(n => n + 1)} /> : undefined}>{error}</Banner> : null}

    <Button label={locating ? 'Finding your location…' : 'Use my current location'} icon="location" variant="secondary" busy={locating} disabled={locked} onPress={() => void locateMe()} />
    <Text style={[type.foot, { color: t.secondary, marginTop: 6, marginBottom: 12 }]}>
      Use this while you’re at your business. Your location is read once, only when you tap, and isn’t tracked.
    </Text>
    {found ? <Banner tone="ok" icon="pin" title="Location found">{found}. Check the address below, then save.</Banner> : null}

    <Field label="Business address" value={fields.address} onChangeText={change('address')} onBlur={() => setTouched(s => ({ ...s, address: true }))}
      placeholder="12, 3rd Cross, Domlur Layout" leadingIcon="pin" multiline maxLength={480} editable={!locked} error={show('address')}
      hint="Building, street and area." />
    <Field label="City" value={fields.city} onChangeText={change('city')} onBlur={() => setTouched(s => ({ ...s, city: true }))}
      placeholder="Bengaluru" maxLength={120} autoCapitalize="words" editable={!locked} error={show('city')} />
    <Field label="Pincode" value={fields.pincode} onChangeText={change('pincode')} onBlur={() => setTouched(s => ({ ...s, pincode: true }))}
      placeholder="560071" keyboardType="number-pad" maxLength={6} editable={!locked} error={show('pincode')} />
    <Text style={[type.foot, { color: t.secondary, marginTop: 4 }]}>
      Use your business’s own address, not a customer’s venue. Customers find you by the areas you serve, not by this address.
    </Text>

    <SectionHeading title="Where customers can find you" />
    <Group>
      <Cell icon="sparkle" title="Services and areas" sub="Add the cities and areas you serve" chevron onPress={() => router.push('/(onboarding)/services' as never)} />
    </Group>
  </Screen>;
}
