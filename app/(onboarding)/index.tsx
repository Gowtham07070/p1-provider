import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerPortfolio } from '@/services/provider-portfolio';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerVerification, type VerificationDocument } from '@/services/provider-verification';
import { placeLine, splitSavedAddress } from '@/services/business-location.mjs';
import { businessDetailsComplete, businessDocumentMissing } from '@/services/business-details.mjs';
import { MIN_PORTFOLIO_PHOTOS, portfolioProgress, setupProgress, type PortfolioProgress } from '@/services/setup-progress';
import { Banner, Button, Cell, Group, Loadable, Screen, Skeleton, Stepper, Tag, type, useTokens, type IconName, type Tone, LoadError } from '@/ui';

type Step = { key: string; title: string; sub: string; href: Href; icon: IconName; state?: 'done' | 'fix' | 'waiting' | 'todo' };

/**
 * Business setup checklist (v2 "Set up your business"). A step is marked only when the backend says so;
 * steps the app can't check yet show no status rather than a guess.
 */
export default function Setup() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProviderSelf | null>(null);
  const [records, setRecords] = useState<VerificationDocument[] | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioProgress | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setError('');
    void (async () => {
      try {
        const mine = await providerProfile.mine(controller.signal);
        if (controller.signal.aborted) return;
        setProfile(mine);
        const [rows, photos] = await Promise.all([
          providerVerification.records(mine.id, controller.signal),
          // A failed photo read leaves the step without a status rather than blocking the whole checklist.
          providerPortfolio.photos(controller.signal).catch(() => null),
        ]);
        if (!controller.signal.aborted) { setRecords(rows); setPortfolio(portfolioProgress(photos)); }
      } catch (cause) { if (!controller.signal.aborted) setError(friendlyError(cause)); }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  const loading = !profile && !error;
  const located = profile ? Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude) : false;
  // More than 3 years of experience: a business document is required, whatever else was sent.
  const businessDocument = businessDocumentMissing(profile?.yearsInBusiness, records);
  const docState: Step['state'] = !records ? undefined
    : !records.length ? 'todo'
    : records.some(r => /REJECTED|DECLINED/i.test(r.status)) ? 'fix'
    : businessDocument ? 'todo'
    : records.every(r => /APPROVED|VERIFIED/i.test(r.status)) ? 'done' : 'waiting';
  const steps: Step[] = [
    { key: 'business', title: 'Business details', sub: 'Name, what you do, experience', href: '/(onboarding)/business' as Href, icon: 'edit', state: profile ? (businessDetailsComplete(profile) ? 'done' : 'todo') : undefined },
    { key: 'location', title: 'Business address', sub: located && profile ? locationLine(profile) : 'Where your business is based', href: '/(onboarding)/location' as Href, icon: 'pin', state: profile ? (located ? 'done' : 'todo') : undefined },
    // Areas are set on the same Location and service areas screen as the address.
    { key: 'services', title: 'Areas you serve', sub: profile?.areas?.length ? `${profile.areas.length} area${profile.areas.length === 1 ? '' : 's'} covered` : 'Where customers can find you', href: '/(onboarding)/location?step=areas' as Href, icon: 'sparkle', state: profile ? (profile.areas?.length ? 'done' : 'todo') : undefined },
    { key: 'portfolio', title: 'Portfolio', sub: portfolioSub(portfolio), href: '/(onboarding)/media?purpose=portfolio' as Href, icon: 'image', state: portfolioState(portfolio) },
    { key: 'documents', title: 'Documents', sub: businessDocument ? 'Business registration or GST certificate required' : 'ID, business proof and bank account', href: '/(onboarding)/verification' as Href, icon: 'shield', state: docState },
  ];
  const next = steps.find(s => s.state !== 'done' && s.state !== 'waiting');
  const progress = profile ? setupProgress(profile, records, portfolio) : null;

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Today', onBack: () => router.replace('/(tabs)/dashboard'), title: 'Set up your business', sub: 'Finish these steps to help more customers discover your business. You can save and come back.' }}
      // Until the steps load, the next one is unknown: a greyed-out Continue rather than a guess.
      footer={loading ? <Button label="Continue" disabled />
        : next ? <Button label={`Continue with ${next.title.toLowerCase()}`} onPress={() => router.push(next.href)} /> : <Button label="Go to Today" variant="secondary" onPress={() => router.replace('/(tabs)/dashboard')} />}
    >
      {error && !profile ? <LoadError title="Your setup didn’t load" error={error} onRetry={() => { setError(''); setReload(n => n + 1); }} />
        : error ? <Banner tone="bad" icon="alert" title="Your setup didn’t load" action={<Button label="Try again" size="sm" variant="secondary" onPress={() => setReload(n => n + 1)} />}>{error}</Banner> : null}
      {/* While loading: the same layout with the real step names, only the parts still on their way shimmering; then it fades into
          the real list in place, with nothing moving. */}
      {error && !profile ? null : <Loadable loading={loading} skeleton={<SetupSkeleton titles={steps.map(step => step.title)} />}>{() => <>
      {progress ? <Stepper step={progress.done} total={progress.total} label={`${progress.done} of ${progress.total} done`} /> : null}
      <Group style={{ marginTop: 16 }}>
        {steps.map((step, i) => <Cell key={step.key} round icon={step.state === 'done' ? 'check' : undefined} mark={step.state === 'done' ? undefined : String(i + 1)} tone={toneFor(step.state)} title={step.title} sub={step.sub} trailing={tagFor(step.state)} onPress={() => router.push(step.href)} />)}
      </Group>
      </>}</Loadable>}
    </Screen>
  );
}

/** The checklist while it loads: the progress bar's shape, then each step row with its name and shimmering status parts. */
function SetupSkeleton({ titles }: { titles: string[] }) {
  const t = useTokens();
  return (
    <View accessibilityLabel="Loading your setup steps">
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
        {titles.map((_, i) => <Skeleton key={i} height={4} radius={2} style={{ flex: 1 }} />)}
      </View>
      <Skeleton width={70} height={12} radius={6} style={{ marginTop: 10 }} />
      <Group style={{ marginTop: 16 }}>
        {titles.map(title => (
          <View key={title} style={styles.row}>
            <Skeleton width={36} height={36} radius={18} />
            <View style={{ flex: 1, gap: 8 }}>
              <Text style={[type.bodyStrong, { color: t.ink }]}>{title}</Text>
              <Skeleton width="62%" height={13} radius={6} />
            </View>
            <Skeleton width={46} height={22} radius={11} />
          </View>
        ))}
      </Group>
    </View>
  );
}

/** Done once the partner has added enough photos; "Fix" when some were rejected and too few remain. Unknown shows no status. */
/** The saved business location as one short line, for example "Domlur, Bengaluru 560071". */
function locationLine(profile: ProviderSelf) {
  const { address, pincode } = splitSavedAddress(profile.address);
  return placeLine({ address, city: profile.city ?? '', pincode }) || 'Location saved';
}

function portfolioState(p: PortfolioProgress | null): Step['state'] {
  if (!p) return undefined;
  if (p.done) return 'done';
  return p.rejected ? 'fix' : 'todo';
}

function portfolioSub(p: PortfolioProgress | null) {
  if (!p) return `Add at least ${MIN_PORTFOLIO_PHOTOS} photos of your work`;
  const parts = [p.done ? `${p.added} photos added` : `${p.added} of ${MIN_PORTFOLIO_PHOTOS} photos added`];
  if (p.waiting) parts.push(`${p.waiting} waiting for approval`);
  if (p.rejected) parts.push(`${p.rejected} rejected`);
  return parts.join(' · ');
}

function toneFor(state: Step['state']): Tone { return state === 'done' ? 'ok' : state === 'fix' ? 'bad' : state === 'waiting' ? 'warn' : 'brand'; }
function tagFor(state: Step['state']) {
  if (state === 'fix') return <Tag label="Fix" tone="bad" />;
  if (state === 'waiting') return <Tag label="In review" tone="warn" />;
  if (state === 'todo') return <Tag label="To do" />;
  return undefined;
}

const styles = StyleSheet.create({
  // The same size as a step row (Cell), so the list does not move when the real rows arrive.
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 11, paddingHorizontal: 14 },
});
