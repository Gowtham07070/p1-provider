import { router as expoRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, AppState, RefreshControl, Text, View, type ScrollView } from 'react-native';
import { DeclineReason } from '@/components/DeclineReason';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { bookings } from '@/services/client';
import { bookingAdvance, bookingStatus, bookingTotal, bookingWhen, declineReasonText, eventLocationText, needsAnswer, respondByText } from '@/services/booking-view.mjs';
import {
  COMPLETION_LOAD_FAILED, COMPLETION_NOTE_MAX, completionApplies, completionErrorMessage, completionPanel, completionReportBody, completionWaitMs,
  isNoCompletion, type BookingCompletion,
} from '@/services/booking-completion.mjs';
import type { Booking } from '@/services/types';
import { Banner, Button, Cell, FadeIn, Field, Group, Screen, SectionHeading, Skeleton, StateView, Tag, inr, type, useLoadGate, useTokens, LoadError } from '@/ui';
import { BottomSheet } from '@/ui/BottomSheet';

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
  // Mark as done: the report Keystone holds (undefined until it has been read, null when none was sent), and sending one.
  const [completion, setCompletion] = useState<BookingCompletion | null>();
  const [completionLoadError, setCompletionLoadError] = useState('');
  const [doneNote, setDoneNote] = useState('');
  const [doneSheet, setDoneSheet] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<{ message: string; retry: boolean } | null>(null);
  const reportingNow = useRef(false);
  // Counts reports sent from this page, so a read that started before one landed cannot put the older state back.
  const completionWrites = useRef(0);
  const [, setClock] = useState(0);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!bookingId || !owner) return () => controller.abort();
    setError('');
    bookings.get(bookingId, { signal: controller.signal })
      .then(row => {
        if (controller.signal.aborted || owner !== user?.id) return;
        setData(row);
        // Nothing is pushed when the report changes (the customer confirms, Keystone decides), so it is read every time the page shows.
        if (!completionApplies(row)) return;
        const writes = completionWrites.current;
        // A fresh read replaces a failed send's "try again" line (the send may have landed); a refusal stays, as it is still true.
        const dropRetry = () => setReportError(current => (current?.retry ? null : current));
        return bookings.completion(bookingId, { signal: controller.signal })
          .then(view => { if (!controller.signal.aborted && completionWrites.current === writes) { setCompletion(view); setCompletionLoadError(''); dropRetry(); } })
          .catch(cause => {
            if (controller.signal.aborted || completionWrites.current !== writes) return;
            // 404 is "not marked done yet", not a failure.
            if (isNoCompletion(cause)) { setCompletion(null); setCompletionLoadError(''); dropRetry(); } else setCompletionLoadError(COMPLETION_LOAD_FAILED);
          });
      })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    // The place is shared only after the partner accepts; a failed lookup only hides that line.
    bookings.eventLocation(bookingId, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted && owner === user?.id) setPlace(eventLocationText(result)); })
      .catch(() => { if (!controller.signal.aborted) setPlace(null); });
    // Back from another app: read the booking and its report again, as the customer may have confirmed meanwhile.
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') setReload(count => count + 1); });
    return () => { controller.abort(); foreground.remove(); };
  }, [bookingId, user?.id, reload]));

  // A page left open until the booking starts offers Mark as done at the start time.
  useEffect(() => {
    const wait = data ? completionWaitMs(data) : null;
    if (wait === null) return undefined;
    const timer = setTimeout(() => setClock(count => count + 1), wait);
    return () => clearTimeout(timer);
  }, [data]);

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
  const reportDone = async (note: string) => {
    if (!bookingId || reportingNow.current) return;
    reportingNow.current = true; setReporting(true); setReportError(null);
    try {
      const view = await bookings.reportCompletion(bookingId, completionReportBody(note));
      completionWrites.current += 1;
      setCompletion(view); setCompletionLoadError(''); setDoneNote('');
    } catch (cause) {
      const failure = completionErrorMessage(cause);
      setReportError(failure);
      // Turned down for a reason that trying again won't change: show what Keystone holds now.
      if (!failure.retry) refresh();
    } finally { reportingNow.current = false; setReporting(false); }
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
  const done = completionPanel(data, completion, new Date(), completionLoadError);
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
      {done || reportError ? <>
        <SectionHeading title="Completion" />
        {done?.quiet ? <View style={{ gap: 2 }}>
          {done.title ? <Text style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{done.title}</Text> : null}
          <Text style={[type.sub, { color: t.secondary }]}>{done.body}</Text>
        </View> : done ? <Banner tone={done.tone} icon={done.icon} title={done.title ?? undefined}>
          {done.note ? <><Text style={[type.sub, { color: t.ink }]}>{done.body}</Text><Text style={[type.sub, { color: t.ink, marginTop: 4 }]}>{done.note}</Text></> : done.body}
        </Banner> : null}
        {/* The last state stays on screen when a later read fails, with a line saying it may be out of date. */}
        {done && done.kind !== 'notStarted' && completion !== undefined && completionLoadError
          ? <Text accessibilityRole="button" accessibilityLabel="Couldn’t refresh. Try again." accessibilityHint="Checks again whether this booking is marked done."
            onPress={refresh} style={[type.sub, { color: t.danger, marginTop: 8 }]}>Couldn’t refresh. Tap to try again.</Text>
          : null}
        {reportError ? <View style={{ marginTop: 12 }}><Banner tone="bad" icon="alert" action={reportError.retry
          ? <Button label="Try again" variant="secondary" size="sm" onPress={() => void reportDone(doneNote)} busy={reporting} disabled={reporting} accessibilityHint="Marks this booking done again." />
          : undefined}>{reportError.message}</Banner></View> : null}
        {done?.action === 'report' ? <View style={{ marginTop: 14 }}><Button label={done.actionLabel ?? 'Mark as done'} icon="check" onPress={() => { if (!reportingNow.current) setDoneSheet(true); }}
          busy={reporting} disabled={reporting || busy} accessibilityHint="Asks you to confirm, then asks the customer to confirm the work is done." /></View> : null}
        {done?.action === 'retry' ? <View style={{ marginTop: 12 }}><Button label={done.actionLabel ?? 'Try again'} variant="secondary" onPress={refresh}
          accessibilityHint="Checks again whether this booking is marked done." /></View> : null}
      </> : null}
      {/* Any time, as on the customer's side: before answering a booking request too. A booking that never went ahead opens the direct chat
          with its customer (Keystone answers that instead of a booking chat). */}
      <View style={{ marginTop: 20 }}><Button label="Message the customer" variant="secondary" icon="chat" onPress={() => void message()} busy={busy} disabled={busy} /></View>
      {doneSheet ? <MarkDoneSheet note={doneNote} onNote={setDoneNote} onClosed={() => setDoneSheet(false)} onSend={() => void reportDone(doneNote)} /> : null}
    </Screen>
  );
}

/** Asks before marking the booking done, with room for a short note to the customer. It is sent only once the sheet has slid away. */
function MarkDoneSheet({ note, onNote, onClosed, onSend }: { note: string; onNote: (value: string) => void; onClosed: () => void; onSend: () => void }) {
  const t = useTokens();
  const left = COMPLETION_NOTE_MAX - note.length;
  return (
    <BottomSheet title="Mark as done" closeLabel="Close without marking it done" onClosed={onClosed} avoidKeyboard>
      {dismiss => (
        <View style={{ paddingTop: 6 }}>
          <Text accessibilityRole="header" style={[type.headline, { color: t.ink }]}>Is the work finished?</Text>
          <Text style={[type.sub, { color: t.secondary, marginTop: 6 }]}>We’ll ask the customer to confirm it happened. Mark it done only once you have delivered the service.</Text>
          <Field label="Note for the customer" optional value={note} onChangeText={onNote} maxLength={COMPLETION_NOTE_MAX} multiline lines={3}
            placeholder="For example: Thank you for having us!" hint={left <= 100 ? `${left} characters left.` : `Up to ${COMPLETION_NOTE_MAX} characters.`} />
          <View style={{ marginTop: 18 }}><Button label="Mark as done" onPress={() => { dismiss(onSend); }} accessibilityHint="Tells the customer the work is done and asks them to confirm." /></View>
          <View style={{ marginTop: 6 }}><Button label="Not now" variant="ghost" onPress={() => { dismiss(); }} accessibilityHint="Closes without marking it done." /></View>
        </View>
      )}
    </BottomSheet>
  );
}
