import { router as expoRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Alert, RefreshControl, Text, View, type ScrollView } from 'react-native';
import { DeclineReason } from '@/components/DeclineReason';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { bookings } from '@/services/client';
import { bookingAdvance, bookingStatus, bookingTotal, bookingWhen, declineReasonText, eventLocationText, needsAnswer, respondByText } from '@/services/booking-view.mjs';
import type { Booking } from '@/services/types';
import { Banner, Button, Cell, FadeIn, Group, Screen, SectionHeading, Skeleton, StateView, Tag, inr, type, useLoadGate, useTokens, LoadError } from '@/ui';

const router = expoRouter as unknown as { push: (href: string) => void; replace: (href: string) => void; back: () => void; canGoBack: () => boolean };
const money = (value: string | number | null | undefined) => { const n = Number(value); return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? inr(n) : null; };

export default function BookingDetail() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Booking>();
  const [place, setPlace] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  // Why they are declining: one of the listed reasons, or Other with their own words.
  const [reasonChoice, setReasonChoice] = useState('');
  const [ownReason, setOwnReason] = useState('');
  const declineReason = declineReasonText(reasonChoice, ownReason);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const submitting = useRef(false);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!bookingId || !owner) return () => controller.abort();
    setError('');
    bookings.get(bookingId, { signal: controller.signal })
      .then(row => { if (!controller.signal.aborted && owner === user?.id) setData(row); })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    // The place is shared only after the partner accepts; a failed lookup only hides that line.
    bookings.eventLocation(bookingId, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted && owner === user?.id) setPlace(eventLocationText(result)); })
      .catch(() => { if (!controller.signal.aborted) setPlace(null); });
    return () => controller.abort();
  }, [bookingId, user?.id, reload]));

  const refresh = () => { setRefreshing(true); setReload(count => count + 1); };
  const act = (kind: 'accept' | 'decline') => {
    if (!bookingId || busy || submitting.current) return;
    const reason = declineReason ?? '';
    if (kind === 'decline' && !reason) {
      setError('Choose a reason to decline this request.');
      return;
    }
    Alert.alert(
      kind === 'accept' ? 'Accept this booking?' : 'Decline this booking?',
      kind === 'accept'
        ? 'You commit to this date and price. The booking is confirmed once the customer pays the advance.'
        : `The customer is told you can’t take it, with your reason: “${reason}”`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: kind === 'accept' ? 'Accept' : 'Decline', style: kind === 'decline' ? 'destructive' : 'default',
          onPress: async () => {
            if (submitting.current) return;
            submitting.current = true; setBusy(true); setError('');
            try {
              const updated = kind === 'accept' ? await bookings.accept(bookingId) : await bookings.decline(bookingId, reason);
              setData(updated); setReasonChoice(''); setOwnReason(''); refresh();
            } catch (cause) {
              setError(friendlyError(cause));
              if (normalizeApiError(cause).status === 409) refresh();
            } finally { submitting.current = false; setBusy(false); }
          } },
      ],
    );
  };
  const message = async () => {
    if (!bookingId || busy || submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try { const conversation = await bookings.conversation(bookingId); router.push(`/conversations/${conversation.id}`); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { submitting.current = false; setBusy(false); }
  };

  // A quick load shows no skeleton; a slower one shows it long enough not to blink.
  const phase = useLoadGate(!data && !error);
  const header = { kind: 'back' as const, backLabel: 'Bookings', onBack: () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/bookings')), title: 'Booking' };
  if (phase !== 'content') return <Screen header={header}>{phase === 'skeleton' ? <FadeIn duration={160}><View style={{ gap: 12, marginTop: 16 }}><Skeleton height={28} width="60%" /><Skeleton height={120} /><Skeleton height={120} /></View></FadeIn> : null}</Screen>;
  if (!data) return <Screen header={header}><LoadError title="Booking unavailable" error={error} fallback="This booking could not be found." onRetry={refresh} /></Screen>;

  const [label, tone] = bookingStatus(data);
  const answer = needsAnswer(data);
  const by = respondByText(data);
  const agreement = data.agreementSnapshot;
  const total = bookingTotal(data);
  const advance = bookingAdvance(data);
  const canMessage = !['CANCELLED', 'EXPIRED'].includes(data.status) && !answer;
  const next = answer ? `The customer asked to book you. Answer${by ? ` by ${by}` : ' soon'}, or the request lapses.`
    : data.status === 'AWAITING_PAYMENT' ? 'You accepted. The booking is confirmed once the customer pays the advance. No payment is recorded yet.'
    : data.status === 'CONFIRMED' ? 'Confirmed. The customer has paid the advance.'
    : data.status === 'CANCELLED' ? 'This booking was cancelled.'
    : data.status === 'EXPIRED' ? 'This request lapsed before it was answered.'
    : null;
  const amountText = (value: string | number | null | undefined) => <Text style={[type.bodyStrong, { color: t.ink }]}>{money(value) ?? '—'}</Text>;

  return (
    <Screen header={header} scrollRef={page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 }}>
        <Text accessibilityRole="header" style={[type.title, { color: t.ink, flex: 1 }]}>{agreement?.items?.[0]?.title || 'Booking request'}</Text>
        <Tag label={label} tone={tone} />
      </View>
      {next ? <View style={{ marginTop: 12 }}><Banner tone={answer ? 'warn' : tone === 'ok' ? 'ok' : 'brand'} icon={answer ? 'clock' : 'info'}>{next}</Banner></View> : null}
      {error ? <View style={{ marginTop: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}

      <SectionHeading title="Event" />
      <Group>
        <Cell icon="calendar" title="When" sub={bookingWhen(data) ?? 'Date to be confirmed'} />
        {place ? <Cell icon="pin" title="Where" sub={place} /> : null}
      </Group>

      <SectionHeading title="Price" />
      <Group>
        {(agreement?.items ?? []).map((item, index) => <Cell key={item.id || `${item.title}-${index}`} title={item.title}
          sub={item.quantity && item.quantity > 1 ? `${item.quantity} × ${money(item.unitPrice) ?? ''}` : undefined} trailing={amountText(item.total ?? item.unitPrice)} />)}
        {Number(agreement?.taxAmount) > 0 ? <Cell title="Tax" trailing={amountText(agreement?.taxAmount)} /> : null}
        {Number(agreement?.discountAmount) > 0 ? <Cell title="Discount" trailing={<Text style={[type.bodyStrong, { color: t.ink }]}>-{money(agreement?.discountAmount)}</Text>} /> : null}
        <Cell title="Total" trailing={amountText(total)} />
        {advance ? <Cell title="Advance the customer pays" trailing={amountText(advance)} /> : null}
      </Group>
      {agreement?.paymentTerms ? <><SectionHeading title="Payment terms" /><Group><Cell icon="receipt" title={agreement.paymentTerms} /></Group></> : null}
      {agreement?.cancellationTerms ? <><SectionHeading title="Cancellation terms" /><Group><Cell icon="doc" title={agreement.cancellationTerms} /></Group></> : null}

      {answer ? <>
        <SectionHeading title="Your answer" />
        <Text style={[type.sub, { color: t.secondary }]}>Accepting commits your date and price. It isn’t a confirmed booking until the customer pays the advance.</Text>
        <View style={{ marginTop: 14 }}><Button label="Accept booking" onPress={() => act('accept')} busy={busy} disabled={busy} /></View>
        <View style={{ marginTop: 22 }}>
          <DeclineReason choice={reasonChoice} onChoice={setReasonChoice} typed={ownReason} onTyped={setOwnReason} disabled={busy}
            onTyping={() => page.current?.scrollToEnd({ animated: true })} />
        </View>
        <View style={{ marginTop: 12 }}><Button label="Decline booking" variant="danger" onPress={() => act('decline')} disabled={busy || !declineReason} /></View>
      </> : null}
      {canMessage ? <View style={{ marginTop: 20 }}><Button label="Message the customer" variant="secondary" icon="chat" onPress={() => void message()} busy={busy} disabled={busy} /></View> : null}
    </Screen>
  );
}
