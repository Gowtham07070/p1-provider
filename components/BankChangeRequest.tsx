import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Banner, Button, Cell, Field, Group, SectionHeading, Tag, type, useTokens } from '@/ui';
import { providerChangeRequests } from '@/services/provider-change-requests';
import {
  REASON_MAX, bankChangeBody, bankChangeProblems, bankConfirmText, canCancelChange, changeRequestErrorMessage, changeRequestNote, changeRequestTitle, changeStatusView,
  pendingBankRequest, requestDate, tidyAccountNumber, tidyIfsc, type BankChangeForm, type ChangeRequestView,
} from '@/services/change-requests.mjs';

const emptyForm = (holderName?: string): BankChangeForm => ({ beneficiaryName: holderName ?? '', accountNumber: '', accountNumberAgain: '', ifsc: '', reason: '' });

/**
 * Asks Keystone's team to change the bank account payouts go to (XAPP-0009). Shown only once the payment account is activated. A bank change
 * already waiting for a decision is shown instead of the form (with Cancel), so a second one is never offered. The new account number is kept
 * in this form alone: it is cleared as soon as the request is sent, and it is never logged. Keystone answers with the masked bank.
 */
export function BankChangeRequest({ holderName }: { holderName?: string }) {
  const t = useTokens();
  const [form, setForm] = useState<BankChangeForm>(() => emptyForm(holderName));
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  // undefined while Keystone is asked; null when no bank change is waiting.
  const [pending, setPending] = useState<ChangeRequestView | null | undefined>(undefined);
  const [justSent, setJustSent] = useState(false);
  // Set before the confirmation opens, so two quick taps cannot open two of them (or send two requests).
  const busyRef = useRef(false);
  const problems = bankChangeProblems(form);
  const set = (key: keyof BankChangeForm, tidy?: (value: string) => string) => (value: string) => {
    setForm(current => ({ ...current, [key]: tidy ? tidy(value) : value })); setError('');
  };

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    providerChangeRequests.list(controller.signal)
      .then(rows => { if (!controller.signal.aborted) setPending(pendingBankRequest(rows)); })
      // Could not tell: the form is offered, and Keystone still refuses a second request (CHANGE_ALREADY_PENDING).
      .catch(() => { if (!controller.signal.aborted) setPending(current => current ?? null); });
    return () => controller.abort();
  }, []));

  const submit = async (body: ReturnType<typeof bankChangeBody>) => {
    // The account number leaves the form as soon as it is sent, whatever the answer.
    setForm(current => ({ ...current, accountNumber: '', accountNumberAgain: '' }));
    setTouched(false);
    setSending(true); setError('');
    try {
      const sent = await providerChangeRequests.requestBankAccount(body);
      setPending(sent); setJustSent(true);
      setForm(emptyForm(holderName));
    } catch (cause) {
      setError(changeRequestErrorMessage(cause));
      // One was already waiting (sent from another phone, say): show it instead of the form.
      providerChangeRequests.list().then(rows => { const found = pendingBankRequest(rows); if (found) setPending(found); }).catch(() => undefined);
    } finally { busyRef.current = false; setSending(false); }
  };

  const send = () => {
    setTouched(true);
    if (busyRef.current || Object.keys(problems).length > 0) return;
    busyRef.current = true;
    const body = bankChangeBody(form);
    const release = () => { busyRef.current = false; };
    Alert.alert('Ask to change your bank?', `${bankConfirmText(form)} Our team checks the new account first.`, [
      { text: 'Check again', style: 'cancel', onPress: release },
      { text: 'Send request', onPress: () => void submit(body) },
    ], { cancelable: true, onDismiss: release });
  };

  const cancel = (request: ChangeRequestView) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const release = () => { busyRef.current = false; };
    Alert.alert('Cancel this request?', 'Our team will not look at it, and payouts stay on your current account.', [
      { text: 'Keep it', style: 'cancel', onPress: release },
      { text: 'Cancel request', style: 'destructive', onPress: () => void (async () => {
        setCancelling(true); setError('');
        try {
          const updated = await providerChangeRequests.cancel(request.id);
          setPending(updated.status === 'PENDING' ? updated : null); setJustSent(false);
        } catch (cause) {
          setError(changeRequestErrorMessage(cause, 'We couldn’t cancel the request. Check your connection and try again.'));
          // It may have been decided or started meanwhile: show what Keystone holds now.
          providerChangeRequests.list().then(rows => setPending(pendingBankRequest(rows))).catch(() => undefined);
        } finally { release(); setCancelling(false); }
      })() },
    ], { cancelable: true, onDismiss: release });
  };

  if (pending === undefined) {
    return (
      <>
        <SectionHeading title="Change bank account" />
        <Text style={[type.foot, { color: t.secondary }]}>Checking for a request you already sent…</Text>
      </>
    );
  }

  if (pending) {
    const status = changeStatusView(pending);
    const note = changeRequestNote(pending);
    const date = requestDate(pending.requestedAt);
    return (
      <>
        <SectionHeading title="Change bank account" />
        {justSent ? <View style={{ marginBottom: 12 }}><Banner tone="ok" icon="check" title="Request sent">Payouts stay on your current account until our team approves it.</Banner></View> : null}
        {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}
        <Group>
          <Cell icon="bank" tone={status.tone} title={changeRequestTitle(pending)} sub={date ? `Requested ${date}` : 'Requested'} trailing={<Tag label={status.label} tone={status.tone} />} />
        </Group>
        {note ? <Text style={[type.foot, { color: pending.applyFailureKind === 'REJECTED' ? t.danger : t.secondary, marginTop: 8 }]}>{note}</Text> : null}
        {canCancelChange(pending) ? (
          <View style={{ alignItems: 'flex-start', marginTop: 8 }}>
            <Button label="Cancel request" variant="ghost" block={false} size="sm" busy={cancelling} disabled={cancelling} onPress={() => cancel(pending)} />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <>
      <SectionHeading title="Change bank account" />
      {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert" title="Request not sent">{error}</Banner></View> : null}
      <Field label="Account holder’s name" value={form.beneficiaryName} onChangeText={set('beneficiaryName')} maxLength={100} autoCapitalize="words"
        hint="Exactly as the bank shows it." error={touched ? problems.beneficiaryName : undefined} />
      <Field label="New account number" value={form.accountNumber} onChangeText={set('accountNumber', tidyAccountNumber)} keyboardType="number-pad"
        autoComplete="off" importantForAutofill="no" maxLength={18} error={touched ? problems.accountNumber : undefined} />
      <Field label="Account number again" value={form.accountNumberAgain} onChangeText={set('accountNumberAgain', tidyAccountNumber)} keyboardType="number-pad"
        autoComplete="off" importantForAutofill="no" contextMenuHidden maxLength={18} error={touched ? problems.accountNumberAgain : undefined} />
      <Field label="IFSC" value={form.ifsc} onChangeText={set('ifsc', tidyIfsc)} autoCapitalize="characters" autoCorrect={false} maxLength={11}
        placeholder="HDFC0001234" error={touched ? problems.ifsc : undefined} />
      <Field label="Reason" optional value={form.reason} onChangeText={set('reason')} maxLength={REASON_MAX} hint="Helps our team check the change."
        error={touched ? problems.reason : undefined} />
      <View style={{ marginTop: 16 }}>
        <Button label={sending ? 'Sending…' : 'Request bank change'} variant="secondary" icon="shield" busy={sending} disabled={sending} onPress={send} />
      </View>
    </>
  );
}
