import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useEventRealtime } from '@/realtime/use-event-realtime';
import { friendlyError } from '@/services/api';
import { ASSIGNMENT_FILTERS, assignmentCounts, assignmentJob, assignmentMatches, assignmentSections, assignmentStage, assignmentStatus } from '@/services/assignment-view.mjs';
import { eventApi, type ProviderAssignment } from '@/services/events';
import { Banner, Button, Cell, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, StateView, Tag, categoryIcon, shortDate, type, useTokens, LoadError } from '@/ui';

const PAGE = 50;

/**
 * Assignments (v2), laid out like Leads and Your quotes: a way into the upcoming-events schedule, a search, one filter per stage, then
 * the work grouped by stage (offers waiting for an answer, accepted, completed, closed). Pages load from the server in steps; a change
 * to any of these events refreshes the list live.
 */
export default function AssignmentsScreen() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<ProviderAssignment[]>();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const pageRef = useRef(1);
  useEventRealtime(user?.id, (data ?? []).map(item => item.eventId), () => setReload(n => n + 1));

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    pageRef.current = 1;
    setError('');
    if (!owner) return () => controller.abort();
    eventApi.providerAssignments(1, PAGE, undefined, { signal: controller.signal }).then(page => {
      if (!controller.signal.aborted && owner === user?.id) { setData(page.data); setHasMore(page.meta.page < page.meta.totalPages); }
    }).catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMore || !user?.id) return;
    setLoadingMore(true);
    const owner = user.id;
    const next = pageRef.current + 1;
    try {
      const page = await eventApi.providerAssignments(next, PAGE);
      if (owner === user?.id) {
        pageRef.current = next;
        setData(current => [...(current ?? []), ...page.data.filter(item => !(current ?? []).some(old => old.id === item.id))]);
        setHasMore(page.meta.page < page.meta.totalPages);
      }
    } catch (cause) { setError(friendlyError(cause)); } finally { setLoadingMore(false); }
  }, [hasMore, loadingMore, user?.id]);

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const searched = useMemo(() => (data ?? []).filter(item => assignmentMatches(item, search)), [data, search]);
  const counts = useMemo(() => assignmentCounts(searched), [searched]);
  const sections = useMemo(() => assignmentSections(searched.filter(item => filter === 'ALL' || assignmentStage(item.status) === filter)), [searched, filter]);
  const rows = sections.reduce((n, section) => n + section.rows.length, 0);
  const filtered = filter !== 'ALL' || !!search.trim();
  const all = useMemo(() => assignmentCounts(data ?? []), [data]);
  const sub = !data ? 'Job offers and accepted work'
    : all.ACTION ? `${all.ACTION} ${all.ACTION === 1 ? 'offer needs' : 'offers need'} your answer`
    : all.ACCEPTED ? `${all.ACCEPTED} accepted ${all.ACCEPTED === 1 ? 'job' : 'jobs'}` : 'Job offers and accepted work';
  // Counts on the chips only once every page is in, so a number never undercounts.
  const showCounts = !!data && !hasMore;

  return (
    <Screen header={{ kind: 'back', backLabel: 'Back', title: 'Assignments', sub }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Group>
        <Cell icon="calendar" title="Upcoming events" sub="Your schedule from accepted work" chevron onPress={() => router.push('/schedule' as never)} />
      </Group>

      <View style={{ marginTop: 20 }}>
        <Field label="Search assignments" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search event, city or job"
          returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      <View style={{ marginTop: 10 }}>
        <ChipRow>
          {ASSIGNMENT_FILTERS.map(([value, label]) => <Chip key={value} label={label} count={showCounts ? counts[value] : undefined} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!data && !error} skeleton={
        <View accessibilityLabel="Loading your assignments" style={{ gap: 12, marginTop: 20 }}><Skeleton height={20} width="40%" /><Skeleton height={96} radius={18} /><Skeleton height={96} radius={18} /></View>
      }>{() => !data ? (
        <LoadError title="Assignments didn’t load" error={error} onRetry={retry} />
      ) : (
        <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {rows ? sections.map(section => (
            <View key={section.key}>
              <SectionHeading title={section.label} trailing={showCounts ? String(counts[section.key]) : undefined} />
              <Group>{section.rows.map(item => <AssignmentRow key={item.id} item={item} />)}</Group>
            </View>
          )) : filtered && !hasMore ? (
            <StateView icon="search" title="No matching assignments" body="Try another search, or pick a different stage." actionLabel="Clear search and filters" onAction={() => { setFilter('ALL'); setSearch(''); }} />
          ) : !hasMore ? (
            <StateView icon="briefcase" title="No assignments yet" body="When Keystone offers you work at an event, the offer shows up here for you to accept or decline." />
          ) : null}
          {hasMore ? <View style={{ marginTop: 14 }}>
            <Button label={loadingMore ? 'Loading…' : 'Show more assignments'} variant="secondary" busy={loadingMore} disabled={loadingMore} onPress={() => void loadMore()} />
          </View> : null}
        </>
      )}</Loadable>
    </Screen>
  );
}

/** One assignment: the event with its date on the right, the job and city, the job's details on one line, and the status beneath. */
function AssignmentRow({ item }: { item: ProviderAssignment }) {
  const t = useTokens();
  const [label, tone] = assignmentStatus(item.status);
  const stage = assignmentStage(item.status);
  const job = assignmentJob(item);
  // The event summary can be missing (an older server, or a removed event): the row still draws, it never crashes.
  const event = item.event ?? null;
  const name = event?.name || 'Event';
  const when = event?.eventDate ? shortDate(event.eventDate) : '';
  const details = item.eventService?.description?.trim().replace(/\s+/g, ' ') ?? '';
  const [bg, fg] = stage === 'ACTION' ? [t.warningBg, t.warning] : stage === 'ACCEPTED' ? [t.successBg, t.success] : stage === 'CLOSED' ? [t.subtle, t.tertiary] : [t.tint, t.link];
  return (
    <Pressable onPress={() => router.push(`/assignments/${item.id}` as never)} accessibilityRole="button"
      accessibilityLabel={[name, label, job, when, event?.city].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name={categoryIcon(job)} size={20} color={fg} /></View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{name}</Text>
              {when ? <Text style={[type.sub, { color: t.secondary, fontWeight: '600' }]}>{when}</Text> : null}
            </View>
            <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{[job, event?.city].filter(Boolean).join(' · ')}</Text>
            {details ? <Text numberOfLines={1} style={[type.sub, { color: t.tertiary, marginTop: 1 }]}>{details}</Text> : null}
            <View style={styles.tag}><Tag label={label} tone={tone} /></View>
          </View>
          <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginTop: 2 },
  body: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', marginTop: 8 },
});
