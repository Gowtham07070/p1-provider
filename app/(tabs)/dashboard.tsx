import { router as expoRouter, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries, leads } from '@/services/client';
import { eventApi, type EventTask, type ProviderAssignment, type ProviderEvent } from '@/services/events';
import { eventCache } from '@/services/event-cache';
import { NotificationBell } from '@/components/NotificationBell';
import { providerProfile } from '@/services/provider-profile';
import { providerVerification } from '@/services/provider-verification';
import { providerPortfolio } from '@/services/provider-portfolio';
import { portfolioProgress, setupProgress } from '@/services/setup-progress';
import type { Inquiry, LeadInvitation } from '@/services/types';
import {
  Banner, Button, Cell, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, Tag, Ticket,
  dateParts, daysUntil, greeting, shortDate, useTokens,
} from '@/ui';

type DashboardData = { inquiries: Inquiry[]; leads: LeadInvitation[]; leadError: boolean; assignments: ProviderAssignment[]; events: ProviderEvent[]; tasks: EventTask[] };
const router = expoRouter as unknown as { push: (href: string) => void; replace: (href: string) => void };
const activeEventStatuses = new Set(['CONFIRMED', 'PLANNING', 'IN_PROGRESS']);
const OPEN_LEAD = ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED'];

const snap = (lead: LeadInvitation, key: string) => { const v = lead.requestSnapshot?.[key]; return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; };
const titleCase = (s: string) => s ? s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ') : s;

export default function Dashboard() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [business, setBusiness] = useState<{ name: string; live: boolean | null; progress?: { done: number; total: number } } | null>(null);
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
        if (!controller.signal.aborted && accountId === user?.id) setData({ inquiries: inquiryRows, leads: leadResult.rows, leadError: leadResult.error, assignments, events, tasks });
      } catch (e) { if (!controller.signal.aborted) setError(friendlyError(e)); }
      finally { if (!controller.signal.aborted) setRefreshing(false); }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  useEffect(() => {
    const controller = new AbortController();
    void providerProfile.mine(controller.signal)
      .then(async mine => {
        setBusiness({ name: mine.businessName, live: null });
        const [live, records, photos] = await Promise.all([
          providerVerification.published(mine.id, controller.signal).catch(() => null),
          providerVerification.records(mine.id, controller.signal).catch(() => null),
          providerPortfolio.photos(controller.signal).catch(() => null),
        ]);
        if (!controller.signal.aborted) setBusiness({ name: mine.businessName, live, progress: records ? setupProgress(mine, records, portfolioProgress(photos)) : undefined });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [user?.id]);

  const retry = () => { setRefreshing(true); setReload((value) => value + 1); };

  const view = useMemo(() => {
    if (!data) return null;
    const pendingLeads = data.leads.filter((item) => OPEN_LEAD.includes(item.status) && Date.parse(item.expiresAt) > now)
      .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
    const pendingAssignments = data.assignments.filter((item) => ['PENDING', 'ASSIGNED'].includes(item.status));
    const activeEvents = data.events.filter((item) => activeEventStatuses.has(item.status));
    const openTasks = data.tasks.filter((item) => !['COMPLETED', 'CANCELLED'].includes(item.status));
    const blocked = openTasks.filter((item) => item.status === 'BLOCKED');
    const next = activeEvents.filter(e => (daysUntil(e.eventDate) ?? -1) >= 0).sort((a, b) => (daysUntil(a.eventDate) ?? 0) - (daysUntil(b.eventDate) ?? 0))[0];
    const job = next ? data.assignments.find(a => a.eventId === next.id && ['ACCEPTED', 'ASSIGNED'].includes(a.status))?.eventService?.title : undefined;
    return { pendingLeads, pendingAssignments, activeEvents, openTasks, blocked, next, job };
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

      {business?.progress && business.progress.done < business.progress.total ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Boost your visibility. ${business.progress.done} of ${business.progress.total} steps complete`} onPress={() => router.push('/(onboarding)')}
          style={({ pressed }) => [styles.boost, { backgroundColor: pressed ? t.press : t.tint }]}>
          <View style={[styles.boostIc, { backgroundColor: t.tint }]}><Icon name="sparkle" size={22} color={t.link} /></View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: t.ink }}>Boost your visibility</Text>
            <Text style={{ fontSize: 13, lineHeight: 17.5, color: t.secondary, marginTop: 2 }}>Complete your profile so more customers can discover and trust your business.</Text>
            <Text style={{ fontSize: 13, lineHeight: 17.5, fontWeight: '600', color: t.link, marginTop: 7 }}>{business.progress.done} of {business.progress.total} steps complete</Text>
          </View>
          <Icon name="chev" size={22} color={t.ink} />
        </Pressable>
      ) : null}

      {error && !data ? (
        <Banner tone="bad" icon="alert" title="Today didn’t load" action={<Button label="Try again" size="sm" variant="secondary" onPress={retry} />}>{error}</Banner>
      ) : <Loadable loading={!view} skeleton={
        <View accessibilityLabel="Loading your business overview" style={{ gap: 12 }}>
          <Skeleton height={20} width="40%" /><Skeleton height={150} radius={18} /><Skeleton height={20} width="35%" /><Skeleton height={170} radius={24} />
        </View>
      }>{() => !view ? null : <>
        {data?.leadError ? <Banner tone="warn" icon="alert">Lead invitations couldn’t be checked. Open Leads and try again. Everything else here is up to date.</Banner> : null}
        {error ? <Banner tone="warn" icon="alert">{error}</Banner> : null}

        <SectionHeading first title="Needs you" trailing={String(view.pendingLeads.length + view.pendingAssignments.length + view.blocked.length)} />
        {view.pendingLeads.length + view.pendingAssignments.length + view.blocked.length ? (
          <Group>
            {view.pendingLeads.slice(0, 3).map(lead => {
              const hours = Math.max(0, Math.floor((Date.parse(lead.expiresAt) - now) / 3_600_000));
              const guests = snap(lead, 'guestCount');
              return <Cell key={lead.id} icon="sparkle" title={`New lead: ${titleCase(snap(lead, 'eventType')) || 'Event'}`}
                sub={[shortDate(snap(lead, 'eventDate')), snap(lead, 'locality') || snap(lead, 'city'), guests ? `${guests} guests` : ''].filter(Boolean).join(', ')}
                trailing={<Tag icon="clock" label={hours < 1 ? 'Under 1 h left' : `${hours} h left`} tone={hours < 12 ? 'bad' : 'warn'} />}
                onPress={() => router.push(`/leads/${lead.id}`)} />;
            })}
            {view.pendingAssignments.slice(0, 2).map(item => <Cell key={item.id} icon="briefcase" tone="warn" title={`Job offer: ${item.event.name}`} sub={[item.eventService?.title, shortDate(item.event.eventDate), item.event.city].filter(Boolean).join(', ')} onPress={() => router.push(`/assignments/${item.id}`)} />)}
            {view.blocked.slice(0, 2).map(task => <Cell key={task.id} icon="alert" tone="bad" title={`Blocked: ${task.title}`} sub={data?.events.find(e => e.id === task.eventId)?.name} onPress={() => router.push(`/events/${task.eventId}/tasks/${task.id}`)} />)}
          </Group>
        ) : <Text style={{ fontSize: 15, color: t.secondary }}>You’re all caught up. New leads and job offers show up here.</Text>}

        <SectionHeading title="Next event" actionLabel="All bookings" onAction={() => router.push('/(tabs)/bookings')} />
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
        })() : <View style={[styles.empty, { backgroundColor: t.surface }]}><Icon name="calendar" size={22} color={t.link} /><Text style={{ flex: 1, fontSize: 15, color: t.secondary }}>No confirmed events coming up. Events you’re booked for appear here.</Text></View>}

        <SectionHeading title="At a glance" />
        <View style={[styles.facts, { backgroundColor: t.surface }]}>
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
