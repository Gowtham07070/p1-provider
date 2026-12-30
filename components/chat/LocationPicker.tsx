import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accuracyLabel, locationPayload, placeFromGeocode, type PlacePayload } from '@/services/chat-media.mjs';
import { keyboardBehavior } from '@/ui/keyboard';
import { Icon, type, useTokens, type IconName } from '@/ui';

type Point = { latitude: number; longitude: number };
type Label = { name: string | null; address: string | null };
type Found = Point & Label;

const labelOf = async (point: Point): Promise<Label> => {
  try { return placeFromGeocode((await Location.reverseGeocodeAsync(point))[0]); } catch { return { name: null, address: null }; }
};

/**
 * Sending a place, WhatsApp style (no live location), without a map: where the partner is now, with how accurate that is, or a place
 * found by searching for it. The phone's location is asked for when this opens; without it, places can still be searched.
 */
export function LocationPicker({ onClose, onSend }: { onClose: () => void; onSend: (place: PlacePayload) => void }) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const alive = useRef(true);
  /** Sent already: a quick second tap on a row never sends the place twice. */
  const sentOnce = useRef(false);
  const [access, setAccess] = useState<'asking' | 'granted' | 'denied'>('asking');
  const [here, setHere] = useState<(Point & { accuracy: number | null }) | null>(null);
  const [hereAddress, setHereAddress] = useState<string | null>(null);
  const [locating, setLocating] = useState(true);
  const [hereError, setHereError] = useState('');
  /** The place "Send this place" sends: the search result tapped. */
  const [place, setPlace] = useState<Found | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchNote, setSearchNote] = useState('');

  useEffect(() => {
    alive.current = true;
    void locate();
    return () => { alive.current = false; };
    // Asked once, as the picker opens.
  }, []);

  const located = (fix: Location.LocationObject) => {
    const point = { latitude: fix.coords.latitude, longitude: fix.coords.longitude };
    setHere({ ...point, accuracy: typeof fix.coords.accuracy === 'number' ? fix.coords.accuracy : null });
    return point;
  };
  const locate = async () => {
    setLocating(true); setHereError('');
    try {
      const asked = await Location.requestForegroundPermissionsAsync();
      if (!alive.current) return;
      if (asked.status !== 'granted') { setAccess('denied'); return; }
      setAccess('granted');
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last && alive.current) located(last);
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (!alive.current) return;
      const point = located(fix);
      const label = await labelOf(point);
      if (alive.current) setHereAddress(label.address);
    } catch {
      if (alive.current) setHereError('We couldn’t read your location. Check that location is turned on, or search for a place.');
    } finally { if (alive.current) setLocating(false); }
  };

  const search = async () => {
    const text = query.trim();
    if (!text || searching) return;
    setSearching(true); setSearchNote(''); setResults([]);
    try {
      const points = (await Location.geocodeAsync(text)).filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)).slice(0, 5);
      const found = await Promise.all(points.map(async p => {
        const label = await labelOf(p);
        return { latitude: p.latitude, longitude: p.longitude, name: label.name ?? text.slice(0, 120), address: label.address };
      }));
      if (!alive.current) return;
      setResults(found);
      if (!found.length) setSearchNote('No places found. Try another name or a fuller address.');
    } catch {
      if (alive.current) setSearchNote('Search isn’t working right now. Check your connection and try again.');
    } finally { if (alive.current) setSearching(false); }
  };
  const choose = (found: Found) => { setPlace(found); setResults([]); setSearchNote(''); };

  const sendHere = () => {
    if (!here || sentOnce.current) return;
    sentOnce.current = true;
    onSend(locationPayload({ latitude: here.latitude, longitude: here.longitude, accuracyMeters: here.accuracy, name: null, address: hereAddress, kind: 'CURRENT' }));
  };
  const sendPlace = () => {
    if (!place || sentOnce.current) return;
    sentOnce.current = true;
    onSend(locationPayload({ ...place, accuracyMeters: null, kind: 'PLACE' }));
  };

  const hereLine = here ? accuracyLabel(here.accuracy) || 'Your position now'
    : access === 'denied' ? 'Location access is off' : hereError || (locating ? 'Finding where you are…' : 'Not found yet');
  const placeLine = place ? [place.name, place.address].filter(Boolean).join(' · ') || `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`
    : 'Search for a place above';

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={[styles.fill, { backgroundColor: t.foundation }]}>
        <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: t.surface, borderBottomColor: t.separator }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close without sending" hitSlop={8} style={styles.round}>
            <Icon name="x" size={24} color={t.ink} strokeWidth={2.2} />
          </Pressable>
          <Text accessibilityRole="header" style={[type.headline, { color: t.ink, flex: 1 }]}>Send location</Text>
        </View>
        <View style={[styles.searchRow, { backgroundColor: t.surface }]}>
          <View style={[styles.searchPill, { backgroundColor: t.subtle }]}>
            <Icon name="search" size={18} color={t.secondary} />
            <TextInput accessibilityLabel="Search for a place" value={query} onChangeText={value => { setQuery(value); if (!value.trim()) { setResults([]); setSearchNote(''); } }}
              onSubmitEditing={() => void search()} returnKeyType="search" placeholder="Search for a place" placeholderTextColor={t.tertiary}
              style={[styles.searchInput, { color: t.ink }]} />
          </View>
          <Pressable onPress={() => void search()} disabled={!query.trim() || searching} accessibilityRole="button" accessibilityLabel="Search"
            accessibilityState={{ disabled: !query.trim() || searching, busy: searching }} style={({ pressed }) => [styles.searchGo, { opacity: !query.trim() ? 0.5 : pressed ? 0.7 : 1 }]}>
            <Text style={[type.buttonSm, { color: t.link }]}>{searching ? 'Searching…' : 'Search'}</Text>
          </Pressable>
        </View>

        <View style={styles.fill}>
          <View style={[styles.fill, styles.noMap]}>
            <Icon name="pin" size={40} color={t.secondary} strokeWidth={1.6} />
            <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>Send where you are, or search for a place to send.</Text>
          </View>
          {results.length || searchNote ? (
            <ScrollView style={[styles.results, { backgroundColor: t.surface }]} keyboardShouldPersistTaps="handled">
              {searchNote ? <Text style={[type.sub, styles.resultNote, { color: t.secondary }]}>{searchNote}</Text> : null}
              {results.map((found, i) => (
                <Pressable key={`${found.latitude},${found.longitude},${i}`} onPress={() => choose(found)} accessibilityRole="button"
                  accessibilityLabel={[found.name, found.address].filter(Boolean).join(', ')} style={({ pressed }) => [styles.result, { borderBottomColor: t.separator }, pressed && { backgroundColor: t.press }]}>
                  <Icon name="pin" size={20} color={t.secondary} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[type.bodyStrong, { color: t.ink }]}>{found.name || found.address}</Text>
                    {found.address && found.name ? <Text numberOfLines={2} style={[type.foot, { color: t.secondary }]}>{found.address}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
        </View>

        <View style={[styles.panel, { backgroundColor: t.surface, borderTopColor: t.separator, paddingBottom: Math.max(insets.bottom, 12) }]}>
          {access === 'denied' ? (
            <View style={[styles.denied, { backgroundColor: t.warningBg }]}>
              <Text style={[type.foot, { color: t.warning, flex: 1 }]}>To send where you are, allow Keystone Partner to use your location in Settings. You can still search for a place.</Text>
              <Pressable onPress={() => { void Linking.openSettings(); }} accessibilityRole="button" accessibilityLabel="Open Settings" hitSlop={6}>
                <Text style={[type.buttonSm, { color: t.link }]}>Open Settings</Text>
              </Pressable>
            </View>
          ) : null}
          <Row icon="location" tint="#16955A" title="Send your current location" detail={hereLine} disabled={!here} onPress={sendHere} />
          <Row icon="pin" tint="#E0336B" title="Send this place" detail={placeLine} disabled={!place} onPress={sendPlace} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Row({ icon, tint, title, detail, disabled, onPress }: { icon: IconName; tint: string; title: string; detail: string; disabled: boolean; onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.5 : 1 }, pressed && { backgroundColor: t.press }]}>
      <View style={[styles.rowIcon, { backgroundColor: tint }]}><Icon name={icon} size={22} color="#FFFFFF" strokeWidth={2} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.bodyStrong, { color: t.link }]}>{title}</Text>
        <Text numberOfLines={2} style={[type.foot, { color: t.secondary }]}>{detail}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  searchPill: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, paddingHorizontal: 14, minHeight: 44 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: Platform.OS === 'ios' ? 10 : 6 },
  searchGo: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  noMap: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  results: { position: 'absolute', top: 0, left: 0, right: 0, maxHeight: 300 },
  resultNote: { padding: 16 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  panel: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingHorizontal: 8 },
  denied: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, marginHorizontal: 8, marginVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14 },
  rowIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
