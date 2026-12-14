import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerVerification, type VerificationDocument } from '@/services/provider-verification';
import { setupProgress } from '@/services/setup-progress';
import { Banner, Button, Cell, Group, Screen, Skeleton, Stepper, Tag, type IconName, type Tone } from '@/ui';

type Step = { key: string; title: string; sub: string; href: Href; icon: IconName; state?: 'done' | 'fix' | 'waiting' | 'todo' };

/**
 * Business setup checklist (v2 "Set up your business"). A step is marked only when the backend says so;
 * steps the app can't check yet show no status rather than a guess.
 */
export default function Setup() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProviderSelf | null>(null);
  const [records, setRecords] = useState<VerificationDocument[] | null>(null);
  const [published, setPublished] = useState<boolean | null>(null);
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
        const [rows, live] = await Promise.all([
          providerVerification.records(mine.id, controller.signal),
          providerVerification.published(mine.id, controller.signal),
        ]);
        if (!controller.signal.aborted) { setRecords(rows); setPublished(live); }
      } catch (cause) { if (!controller.signal.aborted) setError(friendlyError(cause)); }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  const loading = !profile && !error;
  const located = profile ? Number.isFinite(profile.latitude) && Number.isFinite(profile.longitude) : false;
  const docState: Step['state'] = !records ? undefined
    : !records.length ? 'todo'
    : records.some(r => /REJECTED|DECLINED/i.test(r.status)) ? 'fix'
    : records.every(r => /APPROVED|VERIFIED/i.test(r.status)) ? 'done' : 'waiting';
  const steps: Step[] = [
    { key: 'business', title: 'Business details', sub: 'Name, about, experience', href: '/(onboarding)/business' as Href, icon: 'edit', state: profile ? (profile.businessName?.trim() ? 'done' : 'todo') : undefined },
    { key: 'location', title: 'Location and travel', sub: located ? [profile?.address, profile?.city].filter(Boolean).join(', ') || 'Location saved' : 'Pin your business on the map', href: '/(onboarding)/location' as Href, icon: 'pin', state: profile ? (located ? 'done' : 'todo') : undefined },
    { key: 'services', title: 'Services', sub: profile?.areas?.length ? `${profile.areas.length} area${profile.areas.length === 1 ? '' : 's'} covered` : 'What you offer and where you work', href: '/(onboarding)/services' as Href, icon: 'sparkle', state: profile ? (profile.areas?.length ? 'done' : 'todo') : undefined },
    // The app can't count portfolio photos yet, so this stays "To do" (as in the design) until it can.
    { key: 'portfolio', title: 'Portfolio', sub: 'Add at least 6 photos of your work', href: '/(onboarding)/media?purpose=portfolio' as Href, icon: 'image', state: profile ? 'todo' : undefined },
    { key: 'documents', title: 'Documents', sub: 'ID, business proof and bank account', href: '/(onboarding)/verification' as Href, icon: 'shield', state: docState },
  ];
  const next = steps.find(s => s.state !== 'done' && s.state !== 'waiting');
  const progress = profile ? setupProgress(profile, records, published) : null;

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Today', onBack: () => router.replace('/(tabs)/dashboard'), title: 'Set up your business', sub: 'Finish these steps to help more customers discover your business. You can save and come back.' }}
      footer={next ? <Button label={`Continue with ${next.title.toLowerCase()}`} onPress={() => router.push(next.href)} /> : <Button label="Go to Today" variant="secondary" onPress={() => router.replace('/(tabs)/dashboard')} />}
    >
      {progress ? <Stepper step={progress.done} total={progress.total} label={`${progress.done} of ${progress.total} done`} /> : null}
      {error ? <Banner tone="bad" icon="alert" title="Your setup didn’t load" action={<Button label="Try again" size="sm" variant="secondary" onPress={() => setReload(n => n + 1)} />}>{error}</Banner> : null}
      {loading ? <Skeleton height={64} radius={14} /> : null}
      <Group style={{ marginTop: 16 }}>
        {steps.map((step, i) => <Cell key={step.key} round icon={step.state === 'done' ? 'check' : undefined} mark={step.state === 'done' ? undefined : String(i + 1)} tone={toneFor(step.state)} title={step.title} sub={step.sub} trailing={tagFor(step.state)} onPress={() => router.push(step.href)} />)}
      </Group>
    </Screen>
  );
}

function toneFor(state: Step['state']): Tone { return state === 'done' ? 'ok' : state === 'fix' ? 'bad' : state === 'waiting' ? 'warn' : 'brand'; }
function tagFor(state: Step['state']) {
  if (state === 'fix') return <Tag label="Fix" tone="bad" />;
  if (state === 'waiting') return <Tag label="In review" tone="warn" />;
  if (state === 'todo') return <Tag label="To do" />;
  return undefined;
}
