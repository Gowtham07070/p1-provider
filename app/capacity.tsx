import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { bookingCapacity } from '@/services/booking-capacity';
import { BUFFER_CHOICES, MAX_CAPACITY, bufferLabel, capacityDraft, capacityLabel, capacityRequests, clampCapacity, serviceNames, unconfirmedServices,
  type CapacityDraft, type CapacityPolicy, type OfferedService } from '@/services/capacity-view.mjs';
import { Banner, Button, Cell, Chip, ChipRow, Group, LoadError, Screen, SectionHeading, StateView, categoryIcon, type, useTokens } from '@/ui';

type Loaded = { canConfigure: boolean; services: OfferedService[]; policies: CapacityPolicy[] };

/**
 * Bookings at the same time: for each service the partner offers, how many bookings it takes at once, and the time it needs before and
 * after each booking. Customers cannot send a booking request for a service until it is set here, so the screen says which are missing.
 */
export default function BookingCapacity() {
  const t = useTokens();
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<CapacityDraft | null>(null);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!user?.id) return () => controller.abort();
    setError('');
    Promise.all([bookingCapacity.mine(controller.signal), bookingCapacity.offered(controller.signal)])
      .then(([settings, services]) => {
        if (controller.signal.aborted) return;
        setLoaded({ canConfigure: settings.canConfigure, services, policies: settings.policies });
        setDraft(current => current ?? capacityDraft(services, settings.policies));
      })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); });
    return () => controller.abort();
  }, [user?.id, reload]);

  const change = useCallback((patch: Partial<CapacityDraft>) => { setDraft(current => (current ? { ...current, ...patch } : current)); setSaved(false); setSaveError(''); }, []);
  const setCapacity = (categoryId: string, value: number) => draft && change({ capacities: { ...draft.capacities, [categoryId]: clampCapacity(value) } });

  const save = async () => {
    if (!loaded || !draft || saving) return;
    setSaving(true); setSaveError(''); setSaved(false);
    try {
      const requests = capacityRequests(loaded.services, draft);
      for (const body of requests) await bookingCapacity.save(body);
      // Confirmed by Keystone: show it at once (and read the settings again in the background).
      setLoaded(current => current && { ...current, policies: [...current.policies.filter(policy => !requests.some(body => body.categoryId === policy.categoryId)),
        ...requests.map(body => ({ ...body, confirmed: true }))] });
      setSaved(true);
      setReload(n => n + 1);
    } catch (cause) { setSaveError(friendlyError(cause)); }
    finally { setSaving(false); }
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile' as never));
  const header = { kind: 'back' as const, backLabel: 'Business', onBack: back, title: 'Bookings at the same time',
    sub: 'How many bookings you can take at once for each service. Customers can book a service only once it is set here.' };
  if (error && !loaded) return <Screen header={header}><LoadError title="Your booking settings didn’t load" error={error} onRetry={() => setReload(n => n + 1)} /></Screen>;
  if (!loaded || !draft) return <Screen header={header}><Loading variant="form" label="Loading your booking settings…" /></Screen>;

  if (!loaded.services.length) return (
    <Screen header={header}>
      <StateView icon="sparkle" title="Add a service first" body="Set how many bookings you can take once you have added the services you offer."
        actionLabel="Add services" onAction={() => router.push('/(onboarding)/services' as never)} />
    </Screen>
  );

  const missing = unconfirmedServices(loaded.services, loaded.policies);
  const locked = !loaded.canConfigure;
  return (
    <Screen header={header}
      footer={<Button testID="capacity-save" label={saving ? 'Saving…' : 'Save'} icon="check" busy={saving} disabled={saving || locked} onPress={() => void save()} />}>
      {locked ? <Banner tone="brand" icon="shield" title="Available once you are verified">You can set this when Keystone has verified and published your business.</Banner>
        : saved && !missing.length ? <Banner tone="ok" icon="check" title="Saved">Customers can now send you booking requests for {serviceNames(loaded.services)}.</Banner>
        : missing.length ? <Banner tone="warn" icon="alert" title="Customers can’t book you yet">Save how many bookings you can take for {serviceNames(missing)}. Until then customers can ask for quotes but cannot book.</Banner>
        : null}
      {saveError ? <View style={{ marginTop: 12 }}><Banner tone="bad" icon="alert" title="Not saved">{saveError}</Banner></View> : null}

      <SectionHeading title="Bookings at the same time" />
      <Group>
        {loaded.services.map(service => {
          const value = draft.capacities[service.categoryId] ?? 1;
          return <Cell key={service.categoryId} icon={categoryIcon(service.name)} title={service.name} sub={capacityLabel(value)}
            trailing={<Counter name={service.name} value={value} disabled={locked || saving} onChange={next => setCapacity(service.categoryId, next)} />} />;
        })}
      </Group>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>A customer can’t book you for a time when this many bookings for the service already overlap it. Up to {MAX_CAPACITY} for each service.</Text>

      <SectionHeading title="Time you need before each booking" trailing={bufferLabel(draft.setupBufferMinutes)} />
      <ChipRow>{BUFFER_CHOICES.map(([minutes, label]) => <Chip key={`setup-${minutes}`} label={label} selected={draft.setupBufferMinutes === minutes}
        onPress={locked || saving ? undefined : () => change({ setupBufferMinutes: minutes })} />)}</ChipRow>
      <SectionHeading title="Time you need after each booking" trailing={bufferLabel(draft.teardownBufferMinutes)} />
      <ChipRow>{BUFFER_CHOICES.map(([minutes, label]) => <Chip key={`teardown-${minutes}`} label={label} selected={draft.teardownBufferMinutes === minutes}
        onPress={locked || saving ? undefined : () => change({ teardownBufferMinutes: minutes })} />)}</ChipRow>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>For setting up and packing up: Keystone keeps this time free around each booking. It applies to all your services.</Text>
    </Screen>
  );
}

/** − value + for one service's capacity. */
function Counter({ name, value, disabled, onChange }: { name: string; value: number; disabled?: boolean; onChange: (value: number) => void }) {
  const t = useTokens();
  const lessOff = disabled || value <= 1;
  const moreOff = disabled || value >= MAX_CAPACITY;
  return (
    <View style={[styles.counter, { borderColor: t.controlEdge }]}>
      <Pressable testID={`capacity-less-${name}`} onPress={() => onChange(value - 1)} disabled={lessOff} hitSlop={6} accessibilityRole="button"
        accessibilityLabel={`One fewer booking at the same time for ${name}`} style={styles.counterBtn}>
        <Text style={[styles.sign, { color: lessOff ? t.tertiary : t.link }]}>−</Text>
      </Pressable>
      <Text testID={`capacity-value-${name}`} accessibilityLabel={`${name}: ${capacityLabel(value)}`} style={[type.bodyStrong, styles.value, { color: t.ink }]}>{value}</Text>
      <Pressable testID={`capacity-more-${name}`} onPress={() => onChange(value + 1)} disabled={moreOff} hitSlop={6} accessibilityRole="button"
        accessibilityLabel={`One more booking at the same time for ${name}`} style={styles.counterBtn}>
        <Text style={[styles.sign, { color: moreOff ? t.tertiary : t.link }]}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  counter: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, height: 40 },
  counterBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  sign: { fontSize: 22, fontWeight: '600', lineHeight: 26 },
  value: { minWidth: 26, textAlign: 'center' },
});
