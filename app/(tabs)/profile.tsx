import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { type AppearancePreference, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { businessStatus } from '@/services/business-status.mjs';
import { providerPortfolio } from '@/services/provider-portfolio';
import { providerProfile } from '@/services/provider-profile';
import { providerVerification } from '@/services/provider-verification';
import { portfolioProgress, setupProgress } from '@/services/setup-progress';
import { Button, Cell, Group, Screen, SectionHeading, Segmented, StatPill, StatRow, type, useTokens, type IconName } from '@/ui';

const go = (href: string) => () => router.push(href as never);

/** Everything about the partner's business, in the order a partner sets it up. */
const BUSINESS: [icon: IconName, title: string, sub: string, href: string][] = [
  ['list', 'Setup checklist', 'See what is left before customers can find you', '/(onboarding)'],
  ['edit', 'Business details', 'Name, what you do, years in business', '/(onboarding)/business'],
  ['pin', 'Location', 'Where your business is based', '/(onboarding)/location'],
  ['sparkle', 'Services and areas', 'What you offer and where you work', '/(onboarding)/services'],
  ['image', 'Portfolio photos', 'Photos of your work', '/(onboarding)/media?purpose=portfolio'],
  ['shield', 'Verification and listing', 'Your documents and whether you are live', '/(onboarding)/verification'],
];
const WORK: [icon: IconName, title: string, sub: string, href: string][] = [
  ['receipt', 'Your quotes', 'Quotes you sent customers', '/quotations'],
  ['bell', 'Notifications', 'Updates from Keystone and customers', '/notifications'],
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
  const [status, setStatus] = useState<{ label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral'; done?: number; total?: number; business?: string }>();

  // Where the business stands, refreshed each time the tab opens: listing status and setup progress (the same figures Today uses).
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    void providerProfile.mine(controller.signal).then(async mine => {
      const [live, records, photos] = await Promise.all([
        providerVerification.published(mine.id, controller.signal).catch(() => null),
        providerVerification.records(mine.id, controller.signal).catch(() => null),
        providerPortfolio.photos(controller.signal).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      const [label, tone] = businessStatus({ live, records });
      const progress = records ? setupProgress(mine, records, portfolioProgress(photos)) : null;
      setStatus({ label, tone, done: progress?.done, total: progress?.total, business: mine.businessName });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [user?.id]));
  const signOutPrompt = () => Alert.alert('Sign out?', 'You will need your email and password to sign in again.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
  ]);

  return (
    <Screen tabs header={{ kind: 'root', title: 'Business', sub: status?.business || 'Your profile, services and settings', right: <NotificationBell filled />, icon: 'briefcase',
      summary: status ? (
        <StatRow>
          <StatPill label={status.label} tone={status.tone} icon={status.tone === 'ok' ? 'check' : 'shield'} onPress={go('/(onboarding)/verification')} />
          {status.total ? <StatPill value={`${status.done} of ${status.total}`} label="set up" tone={status.done === status.total ? 'ok' : 'brand'} icon="list" onPress={go('/(onboarding)')} /> : null}
        </StatRow>
      ) : undefined }}>
      <View style={[styles.card, { backgroundColor: t.surface }]}>
        <View style={[styles.avatar, { backgroundColor: t.link }]}>
          <Text style={[styles.initial, { color: t.onAction }]}>{name.trim().charAt(0).toUpperCase() || 'K'}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[type.section, { color: t.ink }]}>{name}</Text>
          {user?.email ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{user.email}</Text> : null}
          <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{user?.phone || 'Phone number not set'}</Text>
        </View>
      </View>

      <SectionHeading title="Your business" />
      <Group>
        {BUSINESS.map(([icon, title, sub, href]) => <Cell key={title} icon={icon} title={title} sub={sub} chevron onPress={go(href)} />)}
      </Group>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>Customers find you only after Keystone verifies and publishes your business.</Text>

      <SectionHeading title="Your work" />
      <Group>
        {WORK.map(([icon, title, sub, href]) => <Cell key={title} icon={icon} title={title} sub={sub} chevron onPress={go(href)} />)}
      </Group>

      <SectionHeading title="Appearance" />
      <Segmented options={APPEARANCE} value={preference} onChange={setPreference} />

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
});
