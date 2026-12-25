import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { BankChangeRequest } from '@/components/BankChangeRequest';
import { SelectField } from '@/components/common/SelectField';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { splitSavedAddress } from '@/services/business-location.mjs';
import { paymentAccount } from '@/services/payment-account-api';
import {
  BANK_CHANGE_CHECKING, BUSINESS_TYPES, INDIAN_STATES, accountStatusView, bankChangeAvailability, initialForm, paymentAccountBody, paymentAccountProblems, tidyDigits, tidyIfsc, tidyPan, tidyPhone, withTestDetails,
  type PaymentAccountForm, type PaymentAccountStatus,
} from '@/services/payment-account.mjs';
import { providerProfile } from '@/services/provider-profile';
import { Banner, Button, Cell, Field, Group, Icon, LoadError, Screen, SectionHeading, SkeletonScreen, StateView, type, useTokens } from '@/ui';

const STATE_OPTIONS = INDIAN_STATES.map(state => ({ value: state, label: state }));

/**
 * Get paid online: the partner's business and bank details, sent through Keystone to Razorpay, which verifies them and then pays the partner's share
 * of each online payment into that bank account. Only the status is kept: PAN and bank details are not stored on the phone or by Keystone.
 */
export default function GetPaidOnline() {
  const t = useTokens();
  const { user } = useAuth();
  const [status, setStatus] = useState<PaymentAccountStatus | null>(null);
  const [form, setForm] = useState<PaymentAccountForm | null>(null);
  const [touched, setTouched] = useState<Partial<Record<keyof PaymentAccountForm, boolean>>>({});
  const [loadError, setLoadError] = useState('');
  const [notEnabled, setNotEnabled] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const sendingRef = useRef(false);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    setLoadError('');
    void (async () => {
      try {
        const [current, profile] = await Promise.all([paymentAccount.status(controller.signal), providerProfile.mine(controller.signal).catch(() => null)]);
        if (controller.signal.aborted) return;
        setStatus(current); setNotEnabled(false);
        const { address, pincode } = splitSavedAddress(profile?.address ?? '');
        // Filled in once; a pull to refresh only updates the status, never what the partner has typed.
        setForm(previous => previous ?? initialForm({ user, profile, address, pincode, bank: current.bank }));
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (normalizeApiError(cause).status === 503) setNotEnabled(true); else setLoadError(friendlyError(cause));
      } finally { if (!controller.signal.aborted) setRefreshing(false); }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  const refresh = () => { setRefreshing(true); setReload(n => n + 1); };
  const view = accountStatusView(status);
  const problems = form ? paymentAccountProblems(form) : {};
  const ready = !!form && Object.keys(problems).length === 0;
  const set = (key: keyof PaymentAccountForm, tidy?: (value: string) => string) => (value: string) => {
    setForm(current => (current ? { ...current, [key]: tidy ? tidy(value) : value } : current)); setError('');
  };
  const show = (key: keyof PaymentAccountForm) => (touched[key] ? problems[key] : undefined);
  const leave = (key: keyof PaymentAccountForm) => () => setTouched(seen => ({ ...seen, [key]: true }));

  const send = () => {
    if (!form) return;
    setTouched(Object.fromEntries(Object.keys(form).map(key => [key, true])));
    if (!ready || sendingRef.current) return;
    Alert.alert('Send to Razorpay for checking?', `Payments will go to the account ending ${form.accountNumber.slice(-4)} (${form.ifsc}). Make sure it is correct: you can't change it while it is being checked.`, [
      { text: 'Check again', style: 'cancel' },
      { text: 'Send', onPress: () => void (async () => {
        sendingRef.current = true; setSending(true); setError('');
        try {
          setStatus(await paymentAccount.submit(paymentAccountBody(form)));
          // Bank and PAN details are not kept once Razorpay has them.
          setForm(current => (current ? { ...current, pan: '', accountNumber: '', accountNumberAgain: '', ifsc: '' } : current));
        } catch (cause) {
          setError(friendlyError(cause));
          // The server notes why it stopped; fetch the status again so the banner says so. What was typed is kept.
          setReload(n => n + 1);
        } finally { sendingRef.current = false; setSending(false); }
      })() },
    ]);
  };

  const header = { kind: 'back' as const, backLabel: 'Back', title: 'Get paid online', sub: 'Customers pay in the app; your share goes to your bank.' };
  if (notEnabled) return <Screen header={header}><StateView icon="wallet" title="Not switched on yet" body="Keystone hasn’t turned on online payments yet. You can add your bank account as soon as it does." /></Screen>;
  if (loadError && !status) return <Screen header={header}><LoadError title="This didn’t load" error={loadError} onRetry={refresh} /></Screen>;
  if (!status || !form) return <Screen header={header}><SkeletonScreen variant="form" label="Loading your payment details" /></Screen>;

  const editing = view.form && status.canSubmit;
  const bankChange = bankChangeAvailability(status);
  return (
    <Screen header={header} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}
      footer={editing ? <Button label={sending ? 'Sending…' : 'Send for checking'} icon="shield" busy={sending} disabled={sending} onPress={send} /> : undefined}>
      <Banner tone={view.tone} icon={view.tone === 'ok' ? 'check' : view.tone === 'brand' ? 'wallet' : view.tone === 'warn' ? 'clock' : 'alert'} title={view.title}>{view.body}</Banner>
      {error ? <View style={{ marginTop: 12 }}><Banner tone="bad" icon="alert" title="Not sent">{error}</Banner></View> : null}

      {editing ? <>
        {__DEV__ ? (
          <View style={{ marginTop: 12 }}>
            <Button label="Fill test details" icon="edit" variant="secondary" disabled={sending}
              onPress={() => { setForm(current => (current ? withTestDetails(current) : current)); setTouched({}); setError(''); }} />
          </View>
        ) : null}
        <SectionHeading title="Your business" />
        <Field label="Legal business name" value={form.legalBusinessName} onChangeText={set('legalBusinessName')} onBlur={leave('legalBusinessName')} maxLength={100}
          autoCapitalize="words" hint="As on your PAN or registration. An individual uses their own name." error={show('legalBusinessName')} />
        <View style={{ marginTop: 16 }}>
          <SelectField label="Business type" placeholder="Choose" options={BUSINESS_TYPES} value={form.businessType}
            onChange={value => { set('businessType')(value); setTouched(seen => ({ ...seen, businessType: true })); }} />
          {show('businessType') ? <Text style={[type.foot, { color: t.danger, marginTop: 6 }]}>{problems.businessType}</Text> : null}
        </View>
        <Field label="PAN" value={form.pan} onChangeText={set('pan', tidyPan)} onBlur={leave('pan')} autoCapitalize="characters" autoCorrect={false}
          autoComplete="off" importantForAutofill="no" maxLength={10} placeholder="ABCDE1234F" error={show('pan')}
          hint={form.businessType && !['individual', 'proprietorship', 'not_yet_registered'].includes(form.businessType) ? 'The business’s own PAN.' : 'Your own PAN.'} />

        <SectionHeading title="Contact" />
        <Field label="Contact person" value={form.contactName} onChangeText={set('contactName')} onBlur={leave('contactName')} maxLength={100} autoCapitalize="words" error={show('contactName')} />
        <Field label="Email" value={form.email} onChangeText={set('email')} onBlur={leave('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={show('email')} />
        <Field label="Mobile number" value={form.phone} onChangeText={set('phone', tidyPhone)} onBlur={leave('phone')} keyboardType="phone-pad" prefix="+91" maxLength={14} error={show('phone')} />

        <SectionHeading title="Business address" />
        <Field label="Street and area" value={form.street1} onChangeText={set('street1')} onBlur={leave('street1')} maxLength={200} multiline lines={2} error={show('street1')} />
        <View style={styles.pair}>
          <View style={{ flex: 1.3 }}><Field label="City" value={form.city} onChangeText={set('city')} onBlur={leave('city')} maxLength={50} autoCapitalize="words" error={show('city')} /></View>
          <View style={{ flex: 1 }}><Field label="Pincode" value={form.postalCode} onChangeText={set('postalCode', value => tidyDigits(value, 6))} onBlur={leave('postalCode')} keyboardType="number-pad" maxLength={6} error={show('postalCode')} /></View>
        </View>
        <View style={{ marginTop: 16 }}>
          <SelectField label="State" placeholder="Choose" options={STATE_OPTIONS} value={form.state} searchable searchPlaceholder="Search states"
            onChange={value => { set('state')(value); setTouched(seen => ({ ...seen, state: true })); }} />
          {show('state') ? <Text style={[type.foot, { color: t.danger, marginTop: 6 }]}>{problems.state}</Text> : null}
        </View>

        <SectionHeading title="Bank account for payouts" />
        <Field label="Account holder’s name" value={form.beneficiaryName} onChangeText={set('beneficiaryName')} onBlur={leave('beneficiaryName')} maxLength={100}
          autoCapitalize="words" hint="Exactly as the bank shows it." error={show('beneficiaryName')} />
        <Field label="Account number" value={form.accountNumber} onChangeText={set('accountNumber', value => tidyDigits(value, 18))} onBlur={leave('accountNumber')}
          keyboardType="number-pad" autoComplete="off" importantForAutofill="no" maxLength={18} error={show('accountNumber')}
          hint={status.bank ? `Last sent: account ending ${status.bank.accountLast4}. Type the full number again to send.` : undefined} />
        <Field label="Account number again" value={form.accountNumberAgain} onChangeText={set('accountNumberAgain', value => tidyDigits(value, 18))} onBlur={leave('accountNumberAgain')}
          keyboardType="number-pad" autoComplete="off" importantForAutofill="no" contextMenuHidden maxLength={18} error={show('accountNumberAgain')} />
        <Field label="IFSC" value={form.ifsc} onChangeText={set('ifsc', tidyIfsc)} onBlur={leave('ifsc')} autoCapitalize="characters" autoCorrect={false}
          maxLength={11} placeholder="HDFC0001234" hint="On your cheque book or bank app." error={show('ifsc')} />

        <Pressable onPress={() => { setForm(current => (current ? { ...current, termsAccepted: !current.termsAccepted } : current)); setTouched(seen => ({ ...seen, termsAccepted: true })); }}
          accessibilityRole="checkbox" accessibilityState={{ checked: form.termsAccepted }} style={[styles.terms, { backgroundColor: t.surface }]}>
          <View style={[styles.box, { borderColor: form.termsAccepted ? t.link : show('termsAccepted') ? t.danger : t.controlEdge, backgroundColor: form.termsAccepted ? t.link : 'transparent' }]}>
            {form.termsAccepted ? <Icon name="check" size={14} color={t.onLink} strokeWidth={2.6} /> : null}
          </View>
          <Text style={[type.sub, { color: t.ink, flex: 1 }]}>I agree to Razorpay’s terms for receiving payments, and confirm these details are correct.</Text>
        </Pressable>
        <View style={[styles.privacy]}>
          <Icon name="lock" size={16} color={t.secondary} />
          <Text style={[type.foot, { color: t.secondary, flex: 1 }]}>Your PAN and bank details go straight to Razorpay. Keystone doesn’t keep them, and they aren’t saved on this phone.</Text>
        </View>
      </> : null}

      {!editing && status.bank ? <>
        <SectionHeading title="Bank account for payouts" />
        <Group>
          <Cell icon="user" title="Account holder" sub={status.bank.beneficiaryName} />
          <Cell icon="wallet" title="Account number" sub={`•••• ${status.bank.accountLast4}`} />
          <Cell icon="shield" title="IFSC" sub={status.bank.ifsc} />
        </Group>
      </> : null}

      {/* Once the payment account is activated, a change of bank is asked for and checked by Keystone's team (XAPP-0009). Keystone says when. */}
      {!editing && bankChange === 'form' ? <View style={{ marginTop: 20 }}><BankChangeRequest holderName={status.bank?.beneficiaryName} /></View> : null}
      {!editing && bankChange === 'checking' ? <Text style={[type.foot, { color: t.secondary, marginTop: 16 }]}>{BANK_CHANGE_CHECKING}</Text> : null}

      {!editing ? (
        <View style={{ marginTop: 20 }}>
          <Button label="Back to Business" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/profile'))} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 12 },
  terms: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginTop: 22 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  privacy: { flexDirection: 'row', gap: 8, marginTop: 12, marginHorizontal: 2 },
});
