import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, RefreshControl, StyleSheet, Text, View, type ScrollView } from 'react-native';
import { DeclineReason } from '@/components/DeclineReason';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { leads } from '@/services/client';
import { MessageCustomerButton } from '@/components/MessageCustomerButton';
import { LEAD_DECLINE_REASONS, declineReasonText } from '@/services/booking-view.mjs';
import { inviteCache } from '@/services/invite-cache';
import { deadline, eventServices, inviteBudget, inviteGuests, invitePriority, inviteStatus, inviteTitle, inviteWhen, isOpenInvite, timeLeft } from '@/services/lead-invitation-view.mjs';
import type { LeadInvitation } from '@/services/types';
import { Banner, Button, Cell, Field, Group, Screen, SectionHeading, StateView, Tag, categoryIcon, type, useTokens, LoadError } from '@/ui';

type Action = 'interest' | 'decline' | 'clarification';
const NOTE_MIN = 3, NOTE_MAX = 2000;

/**
 * One lead invitation (v2): the deadline first, then the event (when, where, guests, budget) and what the customer needs, with the
 * reply in a bar at the bottom. "I'm interested" is the main action; asking a question opens a short note first, and declining a list of reasons.
 * Opening an unanswered invitation tells Keystone it has been seen.
 */
export default function LeadInvitationDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTokens();
  const { user } = useAuth();
  // Starts from the list's copy, so the screen slides in drawn rather than as a placeholder; it refreshes straight after.
  const [lead, setLeadState] = useState<LeadInvitation | undefined>(() => inviteCache.get(user?.id, id));
  const setLead = (value: LeadInvitation) => { if (user?.id) inviteCache.set(user.id, value); setLeadState(value); };
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // Which note is being written: a question for the customer, or the reason for declining.
  const [compose, setCompose] = useState<'clarification' | 'decline' | null>(null);
  // Declining: one of the listed reasons, or Other with their own words (typed into `note`).
  const [reasonChoice, setReasonChoice] = useState('');
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const submitting = useRef(false);
  const seen = useRef<string | null>(null);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!id || !owner) return () => controller.abort();
    setError('');
    leads.get(id, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted && owner === user?.id) setLead(value);
    }).catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [id, user?.id, reload]));

  // Opening a new invitation marks it viewed, once; if that fails nothing changes for the partner, so it stays quiet.
  useEffect(() => {
    if (!lead || lead.status !== 'INVITED' || !isOpenInvite(lead) || seen.current === lead.id) return;
    seen.current = lead.id;
    leads.view(lead.id).then(setLead).catch(() => undefined);
  }, [lead]);

  const refresh = () => { setRefreshing(true); setReload(v => v + 1); };
  // What would be sent now, or '' while it is not ready.
  const draft = compose === 'decline' ? declineReasonText(reasonChoice, note, LEAD_DECLINE_REASONS) ?? '' : note.trim();
  const startCompose = (kind: 'clarification' | 'decline' | null) => { setCompose(kind); setNote(''); setReasonChoice(''); setError(''); };
  const send = (kind: Action) => {
    if (!lead || busy || submitting.current) return;
    const message = kind === 'interest' ? '' : draft;
    if (kind !== 'interest' && (message.length < NOTE_MIN || message.length > NOTE_MAX)) {
      setError(kind === 'decline' ? 'Choose a reason so Keystone can tell the customer.' : 'Write your question (at least three characters).');
      return;
    }
    const title = { interest: 'Tell the customer you’re interested?', decline: 'Decline this invitation?', clarification: 'Send your question?' }[kind];
    const detail = {
      interest: 'Keystone lets the customer know. This is not a booking yet: you send a quote next.',
      decline: `The customer is told you can’t take this request: “${message}”. You can’t undo this.`,
      clarification: 'Keystone shares your question with the customer. You can still reply before the time runs out.',
    }[kind];
    Alert.alert(title, detail, [
      { text: 'Cancel', style: 'cancel' },
      { text: kind === 'decline' ? 'Decline' : kind === 'interest' ? 'I’m interested' : 'Send', style: kind === 'decline' ? 'destructive' : 'default', onPress: () => {
        if (submitting.current) return;
        submitting.current = true; setBusy(true); setError('');
        const op = kind === 'interest' ? leads.interest(lead.id, message || undefined) : kind === 'decline' ? leads.decline(lead.id, message) : leads.clarification(lead.id, message);
        void op.then(result => { setLead(result); startCompose(null); refresh(); })
          .catch(cause => { setError(friendlyError(cause)); if (normalizeApiError(cause).status === 409) refresh(); })
          .finally(() => { submitting.current = false; setBusy(false); });
      } },
    ]);
  };

  if (!lead && !error) return <Loading variant="detail" label="Loading invitation…" />;
  if (!lead) return (
    <Screen header={{ kind: 'back', backLabel: 'Invitations' }}>
      <LoadError title="This invitation didn’t load" error={error} fallback="It may no longer be available." onRetry={refresh} />
    </Screen>
  );

  const snapshot = lead.requestSnapshot ?? {};
  const open = isOpenInvite(lead);
  const interested = lead.status === 'INTERESTED';
  const [statusLabel, statusTone] = inviteStatus(lead);
  const left = timeLeft(lead.expiresAt);
  const when = inviteWhen(snapshot);
  const guests = inviteGuests(snapshot);
  const budget = inviteBudget(snapshot);
  const priority = invitePriority(lead);
  const need = typeof snapshot.requirements === 'string' ? snapshot.requirements.trim() : '';
  // A whole event offered to event managers: every service, so one manager can quote for all of it.
  const services = eventServices(snapshot);
  const city = typeof snapshot.city === 'string' ? snapshot.city : '';
  const locality = typeof snapshot.locality === 'string' ? snapshot.locality : '';

  // Nothing to answer once it is closed; while open, the reply (or the note being written) sits in the bottom bar.
  const footer = !open ? undefined : compose ? (
    <View style={{ gap: 10 }}>
      <Button label={compose === 'decline' ? 'Decline invitation' : 'Send question'} variant={compose === 'decline' ? 'danger' : 'primary'} busy={busy}
        disabled={busy || draft.length < NOTE_MIN} onPress={() => send(compose)} />
      <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => startCompose(null)} />
    </View>
  ) : (
    <View style={{ gap: 10 }}>
      {interested
        ? <Button label={services.length ? 'Quote for everything' : 'Create quotation'} icon="receipt" disabled={busy} onPress={() => router.push({ pathname: '/quotations/create', params: { inquiryId: lead.requestId } } as never)} />
        : <Button label="I’m interested" busy={busy} disabled={busy} onPress={() => send('interest')} />}
      <View style={styles.pair}>
        <Button label="Ask a question" variant="secondary" size="sm" block disabled={busy} style={{ flex: 1 }} onPress={() => startCompose('clarification')} />
        <Button label="Decline" variant="ghost" size="sm" block disabled={busy} style={{ flex: 1 }} onPress={() => startCompose('decline')} />
      </View>
    </View>
  );

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Invitations', title: inviteTitle(snapshot), sub: 'A customer request Keystone matched to you',
        // Open: the time left (it does not change as the invitation is marked viewed on arrival). Closed: how it ended.
        right: open ? <Tag icon="clock" label={left.label} tone={left.tone} /> : <Tag label={statusLabel} tone={statusTone} /> }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}
      footer={footer} scrollRef={page}
    >
      {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}

      {open && interested ? (
        <Banner tone="ok" icon="check" title="You’re interested">
          Send your quote before {deadline(lead.expiresAt)} so the customer can compare and book.
        </Banner>
      ) : open && lead.status === 'CLARIFICATION_REQUESTED' ? (
        <Banner tone="brand" icon="chat" title="Question sent">
          Keystone has shared your question with the customer. You can still reply until {deadline(lead.expiresAt)}.
        </Banner>
      ) : open ? (
        <Banner tone={left.tone === 'bad' ? 'bad' : 'warn'} icon="clock" title={`Reply within ${left.label.replace(' left', '')}`}>
          By {deadline(lead.expiresAt)}. After that Keystone offers the request to other partners.
        </Banner>
      ) : (
        <Banner tone="brand" icon="info" title="This invitation is closed">
          {lead.status === 'QUOTED' ? 'You sent a quote for this request. Follow it from your quotes and leads.'
            : lead.status === 'DECLINED' ? 'You declined this request.'
            : 'It can no longer be answered. Open Leads for the request’s latest state.'}
        </Banner>
      )}

      {/* The customer marked it Priority with a boost, to hear back sooner. */}
      {priority ? <View style={{ marginTop: 12 }}><Banner tone="warn" icon="star" title={priority}>The customer added a priority boost to hear back sooner. It is paid on top of the quote to the first vendor they book and pay for this event.</Banner></View> : null}

      <SectionHeading title="The event" />
      <Group>
        <Cell icon="calendar" title={when.date || 'Date not given'} sub={when.time || undefined} />
        <Cell icon="pin" title={locality || city || 'Place not given'} sub={locality && city ? city : undefined} />
        {guests ? <Cell icon="users" title={guests} /> : null}
        {budget ? <Cell icon="rupee" title={budget} sub={services.length ? 'Total of the services’ budgets' : 'Customer’s budget'} /> : null}
      </Group>

      {services.length ? (
        <>
          <SectionHeading title={`The whole event · ${services.length === 1 ? '1 service' : `${services.length} services`}`} />
          <Text style={[type.sub, { color: t.secondary, marginBottom: 8, marginHorizontal: 2 }]}>The customer wants one event manager to handle all of this. Your quote covers every service.</Text>
          <Group>
            {services.map(service => <Cell key={service.title} icon={categoryIcon(service.title)} title={service.title} sub={[service.budget, service.notes].filter(Boolean).join(' · ') || 'No budget given'} />)}
          </Group>
        </>
      ) : need ? (
        <>
          <SectionHeading title="What they need" />
          <Group><Text style={[type.body, styles.need, { color: t.ink }]}>{need}</Text></Group>
        </>
      ) : null}

      {/* Any time, open or closed: the vendor's one chat with this customer. */}
      {!compose ? <MessageCustomerButton target={{ requestId: lead.requestId }} /> : null}

      {open && compose ? (
        <>
          <SectionHeading title={compose === 'decline' ? 'Why are you declining?' : 'Your question'} />
          {compose === 'decline' ? (
            // Below the fold when it opens, so the page moves down to it.
            <View onLayout={() => { if (!reasonChoice) page.current?.scrollToEnd({ animated: true }); }}>
              <DeclineReason label="Reason for declining" reasons={LEAD_DECLINE_REASONS} choice={reasonChoice} onChoice={setReasonChoice} typed={note} onTyped={setNote}
                disabled={busy} onTyping={() => page.current?.scrollToEnd({ animated: true })} />
            </View>
          ) : (
            <Field label="Question for the customer" hideLabel value={note} onChangeText={setNote} multiline maxLength={NOTE_MAX} editable={!busy} autoFocus
              placeholder="For example: is the venue indoors or outdoors?" />
          )}
          <Text style={[type.sub, { color: t.secondary, marginTop: 8, marginHorizontal: 2 }]}>
            {compose === 'decline' ? 'Keystone passes a short reason on to the customer.' : 'Keystone passes your question on to the customer.'}
          </Text>
        </>
      ) : null}

    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  need: { padding: 16, lineHeight: 23 },
});
