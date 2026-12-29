import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { phoneApi } from '@/services/phone-api';
import {
  codeSentText, codeSentView, displayPhone, newPhoneProblem, phoneChangeResult, phoneChangedText, phoneErrorMessage, phoneStatusView,
  type CodeSent, type PhoneStatus,
} from '@/services/phone.mjs';
import { Banner, Button, Cell, Field, Group, OtpBoxes, Screen, SkeletonScreen, Tag, type, useTokens } from '@/ui';

type Step = 'start' | 'code' | 'done';

/**
 * Confirm the phone number by SMS (`?mode=confirm`), or change it (`?mode=change`: the new number and the account password, then the code sent
 * to the new number when SMS is available). While SMS is off, a new number is saved at once and Keystone's team calls it to confirm it.
 */
export default function PhoneNumber() {
  const t = useTokens();
  const { refreshUser } = useAuth();
  const params = useLocalSearchParams<{ mode?: string | string[] }>();
  const mode = (Array.isArray(params.mode) ? params.mode[0] : params.mode) === 'confirm' ? 'confirm' : 'change';
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState<Step>('start');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState<CodeSent | null>(null);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState<'' | 'send' | 'confirm'>('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const busyRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    phoneApi.status(controller.signal)
      .then(next => { if (!controller.signal.aborted) setStatus(next); })
      .catch(cause => { if (!controller.signal.aborted) setLoadError(phoneErrorMessage(cause, 'Your phone number didn’t load. Go back and try again.')); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown(seconds => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile'));
  const header = { kind: 'back' as const, backLabel: 'Business', title: mode === 'confirm' ? 'Confirm your number' : 'Change phone number',
    sub: mode === 'confirm' ? 'We text a 6-digit code to the number on your account.' : 'Customers who book you can reach you on this number.' };

  /** Runs one request at a time: a new code voids the one being typed, so Confirm and Send never overlap. */
  const run = async (kind: 'send' | 'confirm', work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(kind); setError(''); Keyboard.dismiss();
    try { await work(); }
    catch (cause) {
      setError(phoneErrorMessage(cause));
      if ((cause as { status?: number })?.status === 401) setCode('');
    } finally { busyRef.current = false; setBusy(''); }
  };
  const codeArrived = (next: CodeSent) => { setSent(next); setCode(''); setCooldown(next.resendAfterSeconds); setStep('code'); };
  const finished = async (text: string) => {
    setPassword(''); setCode(''); setDone(text); setStep('done');
    await refreshUser().catch(() => undefined);
  };

  const sendCode = () => run('send', async () => {
    if (mode === 'confirm') {
      const next = codeSentView(await phoneApi.requestVerification());
      if (!next) throw new Error('Keystone did not confirm the code was sent.');
      codeArrived(next);
      return;
    }
    setTouched(true);
    if (newPhoneProblem(phone) || !password) return;
    const result = phoneChangeResult(await phoneApi.change(phone.trim(), password));
    if (!result) throw new Error('Keystone did not confirm the change.');
    if (result.step === 'code') codeArrived(result);
    else await finished(phoneChangedText(result));
  });

  const confirm = () => run('confirm', async () => {
    if (!/^\d{6}$/.test(code)) { setError('Enter the 6-digit code we sent you.'); return; }
    if (mode === 'confirm') {
      await phoneApi.confirmVerification(code);
      await finished('Your phone number is confirmed.');
    } else {
      const result = phoneChangeResult(await phoneApi.confirmChange(code));
      await finished(phoneChangedText(result?.step === 'done' ? result : { phone: phone.trim(), confirmed: true }));
    }
  });

  if (loadError) return <Screen header={header}><Banner tone="bad" icon="alert">{loadError}</Banner></Screen>;
  if (!status) return <Screen header={header}><SkeletonScreen variant="form" label="Loading your phone number" /></Screen>;
  const view = phoneStatusView(status);

  if (step === 'done') {
    return (
      <Screen header={header} footer={<Button label="Back to Business" variant="secondary" onPress={back} />}>
        <Banner tone="ok" icon="check" title="Done">{done}</Banner>
      </Screen>
    );
  }

  if (step === 'code') {
    return (
      <Screen header={{ ...header, onBack: () => { setStep('start'); setError(''); setCode(''); } }}
        footer={<Button testID="phone-confirm" label={busy === 'confirm' ? 'Checking…' : 'Confirm'} busy={busy === 'confirm'} disabled={!!busy} onPress={() => void confirm()} />}>
        {error ? <Banner tone="bad" icon="alert">{error}</Banner> : <Banner tone="brand" icon={null}>{codeSentText(sent)}</Banner>}
        <OtpBoxes testID="phone-code" value={code} onChange={value => { setCode(value); setError(''); }} autoFocus />
        <View style={{ marginTop: 8, alignItems: 'flex-start' }}>
          <Button label={cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'} variant="ghost" block={false} busy={busy === 'send'}
            disabled={cooldown > 0 || !!busy} onPress={() => void sendCode()} />
        </View>
      </Screen>
    );
  }

  if (mode === 'confirm') {
    return (
      <Screen header={header} footer={view?.action === 'confirm' ? <Button label={busy ? 'Sending…' : 'Send code'} busy={!!busy} disabled={!!busy} onPress={() => void sendCode()} /> : undefined}>
        {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}
        {view ? <Group><Cell icon="phone" tone={view.tone} title={view.title} sub={view.sub} trailing={<Tag label={view.tag} tone={view.tone} />} /></Group> : null}
        {view && view.action !== 'confirm' && !status.phoneVerifiedAt ? <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>Codes by SMS aren’t available yet.</Text> : null}
      </Screen>
    );
  }

  const phoneIssue = newPhoneProblem(phone);
  return (
    <Screen header={header}
      footer={<Button testID="phone-change-submit" label={busy ? 'Sending…' : 'Change number'} busy={!!busy} disabled={!!busy} onPress={() => void sendCode()} />}>
      {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}
      <Group><Cell icon="phone" title="Current number" sub={status.phone ? displayPhone(status.phone) : 'Not set'} /></Group>
      <Field testID="phone-new-number" label="New mobile number" prefix="+91" value={phone} onChangeText={value => { setPhone(value); setError(''); }} keyboardType="phone-pad"
        autoComplete="tel-national" textContentType="telephoneNumber" maxLength={16} error={touched ? phoneIssue ?? undefined : undefined}
        hint={status.smsAvailable ? 'We text a code to the new number to confirm it.' : 'Our team will call the new number to confirm it.'} />
      <Field testID="phone-password" label="Current password" value={password} secureToggle onChangeText={value => { setPassword(value); setError(''); }} autoComplete="current-password"
        textContentType="password" maxLength={128} error={touched && !password ? 'Enter your password.' : undefined} />
    </Screen>
  );
}
