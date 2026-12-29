import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerChangeRequests } from '@/services/provider-change-requests';
import { providerProfile } from '@/services/provider-profile';
import { REASON_MAX, NAME_MAX, businessNameBody, businessNameProblem, changeRequestErrorMessage, reasonProblem, type ChangeRequestView } from '@/services/change-requests.mjs';
import { Banner, Button, Cell, Field, Group, Screen } from '@/ui';

/**
 * Asks Keystone's team to change a verified business name (XAPP-0009). The current name stays until a request is approved. Only the new
 * name and an optional reason are sent; once sent, the request shows under Requests on the profile.
 */
export default function BusinessNameChange() {
  const { user } = useAuth();
  const [current, setCurrent] = useState<{ name: string } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<ChangeRequestView | null>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    providerProfile.mine(controller.signal)
      .then(profile => { if (!controller.signal.aborted) setCurrent({ name: profile.businessName }); })
      .catch(cause => { if (!controller.signal.aborted) setLoadError(friendlyError(cause)); });
    return () => controller.abort();
  }, [user?.id]);

  const header = { kind: 'back' as const, backLabel: 'Business details', title: 'Change business name', sub: 'Our team checks every name change before it goes live.' };
  if (loadError) return <Screen header={header}><Banner tone="bad" icon="alert">{loadError}</Banner></Screen>;
  if (!current) return <Screen header={header}><Loading variant="form" label="Loading your business name…" /></Screen>;

  if (sent) {
    return (
      <Screen header={header} footer={<Button label="Back to Business details" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(onboarding)/business' as never))} />}>
        <Banner tone="ok" icon="check" title="Request sent">
          Your name stays {current.name} until our team approves {sent.newBusinessName}. You can follow it under Requests on your profile.
        </Banner>
      </Screen>
    );
  }

  const problem = businessNameProblem(name, current.name);
  const reasonIssue = reasonProblem(reason);
  const submit = async () => {
    setTouched(true);
    if (sendingRef.current || problem || reasonIssue) return;
    sendingRef.current = true; setSending(true); setError(''); Keyboard.dismiss();
    try { setSent(await providerChangeRequests.requestBusinessName(businessNameBody(name, reason))); }
    catch (cause) { setError(changeRequestErrorMessage(cause)); }
    finally { sendingRef.current = false; setSending(false); }
  };

  return (
    <Screen header={header}
      footer={<Button testID="name-change-submit" label={sending ? 'Sending…' : 'Send request'} busy={sending} disabled={sending || !!problem || !!reasonIssue} onPress={() => void submit()} />}>
      {error ? <Banner tone="bad" icon="alert" title="Request not sent">{error}</Banner> : null}
      <Group>
        <Cell icon="shield" title="Current name" sub={current.name} />
      </Group>
      <Field testID="name-change-name" label="New business name" value={name} onChangeText={value => { setName(value); setError(''); }} maxLength={NAME_MAX} autoCapitalize="words" returnKeyType="next"
        placeholder="The name customers should see" error={touched ? problem ?? undefined : undefined} />
      <Field testID="name-change-reason" label="Reason" optional value={reason} onChangeText={value => { setReason(value); setError(''); }} maxLength={REASON_MAX} multiline lines={3}
        hint="Helps our team check the change." error={touched ? reasonIssue ?? undefined : undefined} />
    </Screen>
  );
}
