import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, View } from 'react-native';
import { ChangeRequests } from '@/components/ChangeRequests';
import { NotificationBell } from '@/components/NotificationBell';
import { PhoneStatus } from '@/components/PhoneStatus';
import { type AppearancePreference, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { businessStatus } from '@/services/business-status.mjs';
import { businessSnapshot, type BusinessSnapshot } from '@/services/business-snapshot';
import { askPushPermission, openPushSettings, pushPermission, pushSupported, registerForPush, type PushState } from '@/services/push';
import { Button, Cell, Group, Screen, SectionHeading, Segmented, Skeleton, StatPill, StatRow, shadow, type, useTokens, type IconName } from '@/ui';

const go = (href: string) => () => router.push(href as never);

/** Everything about the partner's business, in the order a partner sets it up. */
const BUSINESS: [icon: IconName, title: string, sub: string, href: string][] = [
  ['list', 'Setup checklist', 'See what is left before customers can find you', '/(onboarding)'],
  ['edit', 'Business details', 'Name, what you do, years of experience', '/(onboarding)/business'],
  ['pin', 'Location and service areas', 'Your address and where customers find you', '/(onboarding)/location'],
  ['sparkle', 'Services', 'What you offer and your prices', '/(onboarding)/services'],
  ['calendar', 'Bookings at the same time', 'How many bookings you take at once, so customers can book you', '/capacity'],
  ['image', 'Portfolio photos', 'Photos of your work', '/(onboarding)/media?purpose=portfolio'],
  ['shield', 'Verification and visibility', 'Your documents and whether customers can see you', '/(onboarding)/verification'],
  ['wallet', 'Get paid online', 'Your bank account for payments in the app', '/(onboarding)/payments'],
];
const WORK: [icon: IconName, title: string, sub: string, href: string][] = [
  ['receipt', 'Your quotes', 'Quotes you sent customers', '/quotations'],
];
const APPEARANCE: readonly { value: AppearancePreference; label: string }[] = [
  { value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' },
];

/** Business (v2): the partner's account, their business setup, shortcuts to their work, appearance and sign-out. */
export default function Profile() {
  const t = useTokens();
  const { user, signOut } = useAuth();
  const { preference, setPreference } = useTheme();
  const name = user?.fullName || user?.name || 'Keystone Partner';
  // Where the business stands (listing status and setup progress, the same figures Today shows). It opens with the last known
  // figures, usually already loaded by Today, and refreshes each time the tab opens.
  const [snapshot, setSnapshot] = useState<BusinessSnapshot | undefined>(() => businessSnapshot.cached(user?.id));
  // Push (when the app is closed), as on the customer app's Profile: the phone's permission, read again whenever this tab shows or the
  // app returns from the phone's settings.
  const [push, setPush] = useState<PushState | null>(null);
  const readPush = useCallback(() => { if (pushSupported) void pushPermission().then(setPush).catch(() => setPush(null)); }, []);
  useFocusEffect(readPush);
  useEffect(() => { const sub = AppState.addEventListener('change', state => { if (state === 'active') readPush(); }); return () => sub.remove(); }, [readPush]);
  const turnOnPush = async () => {
    if (!push) return;
    if (push.status === 'granted' || !push.canAskAgain) { void openPushSettings(); return; }
    const next = await askPushPermission().catch(() => null);
    if (next) setPush(next);
    if (next?.status === 'granted') void registerForPush().catch(() => undefined);
  };
  useFocusEffect(useCallback(() => {
    const owner = user?.id;
    if (!owner) return undefined;
    let active = true;
    const cached = businessSnapshot.cached(owner);
    if (cached) setSnapshot(cached);
    businessSnapshot.load(owner).then(next => { if (active) setSnapshot(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.id]));
  const [statusLabel, statusTone] = businessStatus({ live: snapshot?.live, records: snapshot?.records });
  const progress = snapshot?.progress;
  // "Sign out" ends this phone's session only; "Sign out everywhere" ends every session of the account. On Android the three buttons are
  // neutral, negative and positive, so "Sign out" stays the main, right-hand action.
  const signOutPrompt = () => Alert.alert('Sign out?', 'You will need your email and password to sign in again.', [
    { text: 'Sign out everywhere', onPress: () => void signOut({ everywhere: true }).catch(() => Alert.alert('Couldn’t sign out everywhere', 'Check your connection and try again.')) },
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOut().catch(() => undefined) },
  ]);

  return (
    <Screen tabs header={{ kind: 'root', title: 'Business', sub: snapshot?.name || 'Your profile, services and settings', right: <NotificationBell filled />, icon: 'briefcase',
      // The pill row always takes its space: placeholders of the same size until the first figures arrive, so nothing jumps.
      summary: snapshot ? (
        <StatRow>
          <StatPill label={statusLabel} tone={statusTone} icon={statusTone === 'ok' ? 'check' : 'shield'} onPress={go('/(onboarding)/verification')} />
          {progress?.total ? <StatPill value={`${progress.done} of ${progress.total}`} label="set up" tone={progress.done === progress.total ? 'ok' : 'brand'} icon="list" onPress={go('/(onboarding)')} /> : null}
        </StatRow>
      ) : (
        <View accessibilityLabel="Loading your business status" style={styles.pending}>
          <Skeleton width={118} height={32} radius={16} /><Skeleton width={112} height={32} radius={16} />
        </View>
      ) }}>
      <View style={[styles.card, { backgroundColor: t.surface, borderWidth: t.hairline, borderColor: t.edgeRaised, boxShadow: shadow(t.elevRaised) }]}>
        <View style={[styles.avatar, { backgroundColor: t.link }]}>
          <Text style={[styles.initial, { color: t.onLink }]}>{name.trim().charAt(0).toUpperCase() || 'K'}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[type.section, { color: t.ink }]}>{name}</Text>
          {user?.email ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{user.email}</Text> : null}
          <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{user?.phone || 'Phone number not set'}</Text>
        </View>
      </View>

      <PhoneStatus userId={user?.id} />

      <SectionHeading title="Your business" />
      <Group>
        {BUSINESS.map(([icon, title, sub, href]) => <Cell key={title} icon={icon} title={title} sub={sub} chevron onPress={go(href)} />)}
      </Group>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>Customers find you only after Keystone verifies and publishes your business.</Text>

      <ChangeRequests />

      <SectionHeading title="Your work" />
      <Group>
        {WORK.map(([icon, title, sub, href]) => <Cell key={title} icon={icon} title={title} sub={sub} chevron onPress={go(href)} />)}
        {push ? <Cell icon="bell" title="When Keystone Partner is closed"
          sub={push.status === 'granted' ? 'New leads and bookings buzz your phone. Change in phone settings.' : push.canAskAgain ? 'Tap to get new leads and bookings as notifications' : 'Turn on in phone settings'}
          trailing={<Text style={[type.sub, { color: push.status === 'granted' ? t.success : t.secondary, fontWeight: '600' }]}>{push.status === 'granted' ? 'On' : 'Off'}</Text>}
          onPress={() => void turnOnPush()} /> : null}
      </Group>

      <SectionHeading title="Appearance" />
      <Segmented options={APPEARANCE} value={preference} onChange={setPreference} commitDelay={220} />

      <View style={{ marginTop: 28 }}>
        <Button label="Sign out" variant="danger" icon="logout" onPress={signOutPrompt} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, padding: 16 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 24, fontWeight: '700' },
  pending: { flexDirection: 'row', gap: 8 },
});
