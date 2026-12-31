import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries, quotations } from '@/services/client';
import { MessageCustomerButton } from '@/components/MessageCustomerButton';
import { quoteStage, quoteStatus, quoteValidity } from '@/services/quote-view.mjs';
import { leadStage, leadStatus, leadTitle } from '@/services/tab-view.mjs';
import type { Inquiry, Quotation } from '@/services/types';
import { Banner, Button, Cell, Group, Icon, LoadError, Screen, SectionHeading, Tag, inr, type, useTokens } from '@/ui';

/**
 * One lead (v2): where it stands first, then the event (when, where, guests, budget), the customer, what they need, and the quotes
 * you have sent for it. The next step (create a quote, or carry on with a draft) sits in the bar at the bottom.
 */
export default function InquiryDetail() {
  const { inquiryId } = useLocalSearchParams<{ inquiryId: string }>();
  const t = useTokens();
  const { user } = useAuth();
  const [inquiry, setInquiry] = useState<Inquiry>();
  const [quotes, setQuotes] = useState<Quotation[]>([]);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!inquiryId || !owner) return () => controller.abort();
    setError('');
    Promise.all([inquiries.get(inquiryId, { signal: controller.signal }), quotations.list(inquiryId, { signal: controller.signal })])
      .then(([nextInquiry, nextQuotes]) => {
        if (!controller.signal.aborted && owner === user?.id) { setInquiry(nextInquiry); setQuotes(nextQuotes); }
      })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [inquiryId, user?.id, reload]));

  const refresh = () => { setRefreshing(true); setReload(n => n + 1); };

  if (!inquiry && !error) return <Loading variant="detail" label="Loading lead…" />;
  if (!inquiry) return (
    <Screen header={{ kind: 'back', backLabel: 'Leads' }}>
      <LoadError title="This lead didn’t load" error={error} fallback="It may no longer be available." onRetry={refresh} />
    </Screen>
  );

  const stage = leadStage(inquiry.status);
  const [statusLabel, statusTone] = leadStatus(inquiry.status);
  const canQuote = !['CONVERTED', 'CLOSED'].includes(inquiry.status);
  const sorted = [...quotes].sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
  const draft = sorted.find(q => q.status === 'DRAFT');
  const live = sorted.find(q => quoteStage(q.status) === 'SENT');
  const accepted = sorted.find(q => quoteStage(q.status) === 'ACCEPTED');

  const date = fullDate(inquiry.eventDate);
  const place = [inquiry.venue, inquiry.locality].filter(Boolean).join(', ');
  const budget = inquiry.budgetMin || inquiry.budgetMax
    ? [inr(inquiry.budgetMin), inr(inquiry.budgetMax)].filter(Boolean).join(' – ')
    : '';
  const need = inquiry.requirements?.trim() ?? '';
  const customer = inquiry.customer;
  const createQuote = () => router.push({ pathname: '/quotations/create', params: { inquiryId: inquiry.id } } as never);
  const openQuote = (id: string) => router.push(`/quotations/${id}` as never);

  // The next step, always in the same place: carry on with a draft, or start a quote. Nothing once the lead is booked or closed.
  const footer = !canQuote ? undefined : draft ? (
    <Button label="Continue your draft quote" icon="edit" onPress={() => openQuote(draft.id)} />
  ) : (
    // A sent quote is fixed, so there is nothing new to create: open it (to withdraw it, or revise it if the customer asked for changes).
    live ? <Button label="Open your quote" icon="receipt" variant="secondary" onPress={() => openQuote(live.id)} />
      : <Button label="Create quotation" icon="receipt" onPress={createQuote} />
  );

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Leads', title: leadTitle(inquiry), sub: 'A customer enquiry for your business',
        right: <Tag label={statusLabel} tone={statusTone} /> }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}
      footer={footer}
    >
      {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}

      {stage === 'BOOKED' ? (
        <Banner tone="ok" icon="check" title="Booked">
          {accepted ? `The customer approved your quote of ${inr(accepted.totalAmount)}. Follow it in Bookings.` : 'The customer booked you for this event. Follow it in Bookings.'}
        </Banner>
      ) : stage === 'CLOSED' ? (
        <Banner tone="brand" icon="info" title="This lead is closed">It no longer takes new quotes.</Banner>
      ) : draft ? (
        <Banner tone="warn" icon="edit" title="Your quote is still a draft">The customer can’t see it until you send it.</Banner>
      ) : live ? (
        <Banner tone="brand" icon="clock" title="Waiting for the customer">
          {[`You sent a quote of ${inr(live.totalAmount)}.`, quoteValidity(live) ? `${quoteValidity(live)}.` : ''].filter(Boolean).join(' ')}
        </Banner>
      ) : (
        <Banner tone="warn" icon="receipt" title="Send your quote">
          The customer is waiting for prices. Quote soon to stay in the running.
        </Banner>
      )}

      <SectionHeading title="The event" />
      <Group>
        <Cell icon="calendar" title={date || 'Date not given'} />
        <Cell icon="pin" title={place || inquiry.city || 'Place not given'} sub={place && inquiry.city ? inquiry.city : undefined} />
        {inquiry.guestCount ? <Cell icon="users" title={`${inquiry.guestCount} guests`} /> : null}
        {budget ? <Cell icon="rupee" title={budget} sub="Customer’s budget" /> : null}
      </Group>

      <SectionHeading title="Customer" />
      <Group>
        <Cell icon="user" title={customer?.name || 'Name not shared'} sub={customer?.phone || customer?.email ? undefined : 'Contact details appear once Keystone shares them'} />
        {customer?.phone ? <Cell icon="phone" title={customer.phone} sub="Call" onPress={() => void Linking.openURL(`tel:${customer.phone}`)} /> : null}
        {customer?.email ? <Cell icon="mail" title={customer.email} sub="Email" onPress={() => void Linking.openURL(`mailto:${customer.email}`)} /> : null}
      </Group>
      {/* Any time: the vendor's one chat with this customer (Keystone keeps contact details out of it until a booking is paid). */}
      <MessageCustomerButton target={{ requestId: inquiry.id }} />

      {need ? (
        <>
          <SectionHeading title="What they need" />
          <Group><Text selectable style={[type.body, styles.need, { color: t.ink }]}>{need}</Text></Group>
        </>
      ) : null}

      <SectionHeading title={sorted.length ? `Your quotes (${sorted.length})` : 'Your quotes'} />
      {sorted.length ? (
        <Group>{sorted.map(q => <QuoteRow key={q.id} quote={q} onPress={() => openQuote(q.id)} />)}</Group>
      ) : (
        <View style={[styles.empty, { borderColor: t.separator }]}>
          <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>
            {canQuote ? 'No quotes yet. Create one when the customer’s needs are clear.' : 'You didn’t send a quote for this lead.'}
          </Text>
        </View>
      )}
    </Screen>
  );
}

/** One quote for this lead: its version and total, how long it is valid, and its status. */
function QuoteRow({ quote, onPress }: { quote: Quotation; onPress: () => void }) {
  const t = useTokens();
  const [label, tone] = quoteStatus(quote.status);
  const stage = quoteStage(quote.status);
  const total = inr(quote.totalAmount);
  const validity = stage === 'DRAFT' || stage === 'SENT' ? quoteValidity(quote) : '';
  const [bg, fg] = stage === 'DRAFT' ? [t.warningBg, t.warning] : stage === 'ACCEPTED' ? [t.successBg, t.success] : stage === 'CLOSED' ? [t.subtle, t.tertiary] : [t.tint, t.link];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[`Version ${quote.version}`, total, label, validity].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name="receipt" size={18} color={fg} /></View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{`Version ${quote.version}`}</Text>
              {total ? <Text style={[type.bodyStrong, { color: t.ink }]}>{total}</Text> : null}
            </View>
            {validity ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{validity}</Text> : null}
            <View style={styles.tag}><Tag label={label} tone={tone} /></View>
          </View>
          <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

/** "Saturday, 9 January 2027": the event date in full, or empty when there is none. */
function fullDate(value?: string | null) {
  const at = value ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const styles = StyleSheet.create({
  need: { padding: 16, lineHeight: 23 },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, paddingVertical: 18, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginTop: 2 },
  body: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', marginTop: 8 },
});
