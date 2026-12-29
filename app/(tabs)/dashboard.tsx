import { router as expoRouter, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries, leads } from '@/services/client';
import { eventApi, type EventTask, type ProviderAssignment, type ProviderEvent } from '@/services/events';
import { eventCache } from '@/services/event-cache';
import { inviteCache } from '@/services/invite-cache';
import { NotificationBell } from '@/components/NotificationBell';
import { businessSnapshot } from '@/services/business-snapshot';
import { bookingCapacity } from '@/services/booking-capacity';
import { serviceNames, unconfirmedServices, type OfferedService } from '@/services/capacity-view.mjs';
import type { Inquiry, LeadInvitation } from '@/services/types';
import { Banner, Button, Cell, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, Ticket, dateParts, daysUntil, greeting, shortDate, shadow, useTokens, LoadError } from '@/ui';

import { isOfflineError } from '@/services/network';
type DashboardData = { inquiries: Inquiry[]; leads: LeadInvitation[]; leadError: boolean; assignments: ProviderAssignment[]; events: ProviderEvent[]; tasks: EventTask[] };
const router = expoRouter as unknown as { push: (href: string) => void; replace: (href: string) => void };
const activeEventStatuses = new Set(['CONFIRMED', 'PLANNING', 'IN_PROGRESS']);
const OPEN_LEAD = ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED'];


export default function Dashboard() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [business, setBusiness] = useState<{ name: string; live: boolean | null; progress?: { done: number; total: number } } | null>(() => {
    const cached = businessSnapshot.cached(user?.id);
    return cached ? { name: cached.name, live: cached.live, progress: cached.progress } : null;
  });
  const [now, setNow] = useState(() => Date.now());

  // Everything on this screen comes from the backend; nothing is estimated.
  useFocusEffect(useCallback(() => {
    const controller = new AbortController(); const accountId = user?.id;
    if (!accountId) return () => controller.abort();
    setError(''); setNow(Date.now());
    void (async () => {
      try {
        const [inquiryRows, leadResult, firstAssignments, firstEvents] = await Promise.all([inquiries.list({ signal: controller.signal }), leads.list({ signal: controller.signal }).then(rows => ({ rows, error: false }), () => ({ rows: [] as LeadInvitation[], error: true })), eventApi.providerAssignments(1, 100, undefined, { signal: controller.signal }), eventCache.events(accountId, 1, 100, controller.signal, refreshing)]);
        const assignments = [...firstAssignments.data];
        for (let page = 2; page <= firstAssignments.meta.totalPages; page += 1) { const next = await eventApi.providerAssignments(page, 100, undefined, { signal: controller.signal }); assignments.push(...next.data); }
        const events = [...firstEvents.data];
        for (let page = 2; page <= firstEvents.meta.totalPages; page += 1) { const next = await eventCache.events(accountId, page, 100, controller.signal, refreshing); events.push(...next.data); }
        const active = events.filter((event) => activeEventStatuses.has(event.status));
        const tasks: EventTask[] = [];
        for (let index = 0; index < active.length; index += 5) { const batch = active.slice(index, index + 5); const lists = await Promise.all(batch.map((event) => eventCache.tasks(accountId, event.id, controller.signal, refreshing))); tasks.push(...lists.flat()); }
        if (!controller.signal.aborted && accountId === user?.id) {
          // Shared with the invitation screens, so opening them from "Your work" slides in drawn.
          if (!leadResult.error) inviteCache.setList(accountId, leadResult.rows);
          setData({ inquiries: inquiryRows, leads: leadResult.rows, leadError: leadResult.error, assignments, events, tasks });
        }
      } catch (e) { if (!controller.signal.aborted) setError(friendlyError(e)); }
      finally { if (!controller.signal.aborted) setRefreshing(false); }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  // The business overview, shared with the Business tab (which then opens with it already in place). Read again each time Today
  // opens or is pulled down, so an approval shows without restarting the app.
  useFocusEffect(useCallback(() => {
    const owner = user?.id;
    if (!owner) return undefined;
    let active = true;
    businessSnapshot.load(owner, name => { if (active) setBusiness(current => current ?? { name, live: null }); })
      .then(next => { if (active) setBusiness({ name: next.name, live: next.live, progress: next.progress }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [user?.id, reload]));

  // A verified, live partner's services that customers cannot book yet: no bookings-at-the-same-time setting saved for them (a
  // booking request for such a service is refused). Only verified partners can save it, so nobody else is asked to.
  const [unbookable, setUnbookable] = useState<OfferedService[] | null>(null);
  useFocusEffect(useCallback(() => {
    if (business?.live !== true || !user?.id) { setUnbookable(null); return undefined; }
    const controller = new AbortController();
    Promise.all([bookingCapacity.mine(controller.signal), bookingCapacity.offered(controller.signal)])
      .then(([settings, services]) => { if (!controller.signal.aborted) setUnbookable(settings.canConfigure ? unconfirmedServices(services, settings.policies) : null); })
      .catch(() => { if (!controller.signal.aborted) setUnbookable(null); });
    return () => controller.abort();
  }, [business?.live, user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload((value) => value + 1); };

  const view = useMemo(() => {
    if (!data) return null;
    const pendingLeads = data.leads.filter((item) => OPEN_LEAD.includes(item.status) && Date.parse(item.expiresAt) > now)
      // Newest first: a lead that just arrived is at the top.
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const activeEvents = data.events.filter((item) => activeEventStatuses.has(item.status));
    const openTasks = data.tasks.filter((item) => !['COMPLETED', 'CANCELLED'].includes(item.status));
    const blocked = openTasks.filter((item) => item.status === 'BLOCKED');
    const next = activeEvents.filter(e => (daysUntil(e.eventDate) ?? -1) >= 0).sort((a, b) => (daysUntil(a.eventDate) ?? 0) - (daysUntil(b.eventDate) ?? 0))[0];
    const job = next ? data.assignments.find(a => a.eventId === next.id && ['ACCEPTED', 'ASSIGNED'].includes(a.status))?.eventService?.title : undefined;
    return { pendingLeads, activeEvents, openTasks, blocked, next, job };
  }, [data, now]);

  const firstName = (user?.name || user?.fullName || '').trim().split(/\s+/)[0];

  return (
    <Screen
      tabs
      header={{ kind: 'brand', title: 'Keystone Partner', sub: business?.name, right: <NotificationBell />,
        onPress: () => router.push('/(tabs)/profile'), pressLabel: business?.name ? `${business.name}, open your profile` : 'Open your profile' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}
    >
      <Text accessibilityRole="header" style={[styles.hello, { color: t.ink }]}>{firstName ? `${greeting()}, ${firstName}` : greeting()}</Text>
      <View style={{ minHeight: 20, marginBottom: 16, justifyContent: 'center' }}>
        {business?.live === true ? (
          <View style={styles.verified}><Icon name="shield" size={15} color={t.success} /><Text style={{ fontSize: 13, fontWeight: '600', color: t.success }}>Verified and live</Text></View>
        ) : business?.live === false ? (
          <Pressable accessibilityRole="link" onPress={() => router.push('/(onboarding)')} style={styles.verified} hitSlop={10}>
            <Icon name="clock" size={15} color={t.warning} /><Text style={{ fontSize: 13, fontWeight: '600', color: t.warning }}>Not live yet. Finish setting up</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Only until the business is verified and live. While that is unknown it stays away too, so a verified partner never sees it flash by. */}
      {business?.live === false && business.progress && business.progress.done < business.progress.total ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Boost your visibility. ${business.progress.done} of ${business.progress.total} steps complete`} onPress={() => router.push('/(onboarding)')}
          style={({ pressed }) => [styles.boost, { backgroundColor: pressed ? t.press : t.tint, borderWidth: t.hairline, borderColor: t.edge }]}>
          <View style={[styles.boostIc, { backgroundColor: t.tint }]}><Icon name="sparkle" size={22} color={t.link} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: t.ink }}>Boost your visibility</Text>
            <Text style={{ fontSize: 13, lineHeight: 17.5, color: t.secondary, marginTop: 2 }}>Complete your profile so more customers can discover and trust your business.</Text>
            <Text style={{ fontSize: 13, lineHeight: 17.5, fontWeight: '600', color: t.link, marginTop: 7 }}>{business.progress.done} of {business.progress.total} steps complete</Text>
          </View>
          <Icon name="chev" size={22} color={t.ink} />
        </Pressable>
      ) : null}

      {unbookable?.length ? (
        <View style={{ marginBottom: 16 }}>
          <Banner tone="warn" icon="calendar" title="Customers can’t book you yet"
            action={<Button testID="capacity-prompt" label="Set it now" size="sm" variant="secondary" onPress={() => router.push('/capacity')} />}>
            Set how many bookings you can take at the same time for {serviceNames(unbookable)}. Until then customers can ask for quotes but cannot book.
          </Banner>
        </View>
      ) : null}

      {error && !data ? (
        <LoadError title="Today didn’t load" error={error} onRetry={retry} />
      ) : <Loadable loading={!view} skeleton={
        <View accessibilityLabel="Loading your business overview" style={{ gap: 12 }}>
          <Skeleton height={20} width="40%" /><Skeleton height={150} radius={18} /><Skeleton height={20} width="35%" /><Skeleton height={170} radius={24} />
        </View>
      }>{() => !view ? null : <>
        {data?.leadError ? <Banner tone="warn" icon="alert">Lead invitations couldn’t be checked. Open Leads and try again. Everything else here is up to date.</Banner> : null}
        {/* Offline is already said by the strip at the top of every page. */}
        {error && !isOfflineError(error) ? <Banner tone="warn" icon="alert">{error}</Banner> : null}

        <SectionHeading first title="Next event" actionLabel="All bookings" onAction={() => router.push('/(tabs)/bookings')} />
        {view.next ? (() => {
          const parts = dateParts(view.next.eventDate);
          const days = daysUntil(view.next.eventDate);
          const stats = [
            view.job ? { label: 'Your job', value: view.job } : null,
            view.next.guestCount ? { label: 'Guests', value: String(view.next.guestCount) } : null,
            days != null ? { label: 'To go', value: days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days` } : null,
          ].filter((s): s is { label: string; value: string } => !!s);
          return <Ticket
            day={parts?.day ?? '–'} month={parts?.month ?? 'Date'} weekday={parts?.weekday ?? 'to set'}
            title={view.next.name} place={view.next.venue || 'Venue to be confirmed'} area={[view.next.locality, view.next.city].filter(Boolean).join(', ')}
            stats={stats}
            actions={<>
              <Button label="Open event" variant="light" size="sm" block onPress={() => router.push(`/events/${view.next!.id}`)} style={{ flex: 1 }} />
              <Button label="Messages" variant="outlineLight" size="sm" block onPress={() => router.push('/(tabs)/messages')} style={{ flex: 1 }} />
            </>}
          />;
        })() : <View style={[styles.empty, { backgroundColor: t.surface, borderWidth: t.hairline, borderColor: t.edge, boxShadow: shadow(t.elevCard) }]}><Icon name="calendar" size={22} color={t.link} /><Text style={{ flex: 1, fontSize: 15, color: t.secondary }}>No confirmed events coming up. Events you’re booked for appear here.</Text></View>}

        <SectionHeading title="At a glance" />
        <View style={[styles.facts, { backgroundColor: t.surface, borderWidth: t.hairline, borderColor: t.edge, boxShadow: shadow(t.elevCard) }]}>
          {[[view.pendingLeads.length, data?.leadError ? 'Leads (unchecked)' : 'Open leads'], [view.activeEvents.length, 'Active events'], [view.openTasks.length, view.blocked.length ? `${view.blocked.length} blocked` : 'Open tasks']].map(([n, label], i) => (
            <View key={String(label)} style={[styles.fact, i > 0 && { borderLeftWidth: 1, borderLeftColor: t.separator }]}>
              <Text style={[styles.factNum, { color: t.ink }]}>{n}</Text>
              <Text style={[styles.factLabel, { color: t.secondary }]}>{label}</Text>
            </View>
          ))}
        </View>

        <SectionHeading title="Your work" />
        <Group>
          <Cell icon="sparkle" title="Lead invitations" sub="Requests Keystone sent you" onPress={() => router.push('/leads')} />
          <Cell icon="receipt" title="Quotes" sub="Drafts, sent and revised quotes" onPress={() => router.push('/quotations')} />
          <Cell icon="briefcase" title="Assignments" sub="Job offers and accepted work" onPress={() => router.push('/assignments')} />
          <Cell icon="list" title="Tasks" sub="Checklists for your events" onPress={() => router.push('/tasks')} />
          <Cell icon="calendar" title="Bookings" sub="Requests and confirmed work" onPress={() => router.push('/(tabs)/bookings')} />
        </Group>
      </>}</Loadable>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hello: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8, marginTop: 6, marginBottom: 4 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  boost: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 18 },
  boostIc: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  empty: { borderRadius: 18, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center' },
  facts: { flexDirection: 'row', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 4 },
  fact: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  factNum: { fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  factLabel: { fontSize: 12, marginTop: 2, textAlign: 'center' },
});
