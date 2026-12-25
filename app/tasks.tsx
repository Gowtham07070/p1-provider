import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useEventRealtime } from '@/realtime/use-event-realtime';
import { friendlyError } from '@/services/api';
import { eventCache } from '@/services/event-cache';
import type { EventTask, ProviderEvent } from '@/services/events';
import { TASK_FILTERS, taskCounts, taskDue, taskMatches, taskSections, taskStage, taskStatus } from '@/services/task-view.mjs';
import { Banner, Button, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, StateView, Tag, type, useTokens, LoadError } from '@/ui';

type TaskRow = { task: EventTask; event: ProviderEvent };
const EVENTS_PAGE = 100;
const PAGE = 40;

/**
 * Tasks (v2), laid out like Leads and Assignments: a search, one filter per stage with its count, then the tasks grouped in the order a
 * partner works them (blocked, in progress, to do, done, cancelled), each with its deadline in words. Every event page is read, then
 * tasks five events at a time through the shared event cache; a change to any of these events refreshes the list live.
 */
export default function TasksScreen() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<TaskRow[]>();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Long lists render in steps so the screen stays quick however many tasks build up.
  const [shown, setShown] = useState(PAGE);
  const realtimeRefresh = useRef(false);
  const eventIds = [...new Set((data ?? []).map(({ event }) => event.id))];
  useEventRealtime(user?.id, eventIds, () => {
    if (!user?.id) return;
    eventIds.forEach(id => eventCache.invalidateEvent(user.id, id));
    realtimeRefresh.current = true;
    setReload(n => n + 1);
  }, eventId => setData(current => current?.filter(row => row.event?.id !== eventId)));

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) return () => controller.abort();
    const force = refreshing || realtimeRefresh.current;
    realtimeRefresh.current = false;
    setError('');
    (async () => {
      try {
        const events: ProviderEvent[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const result = await eventCache.events(owner, page, EVENTS_PAGE, controller.signal, force);
          events.push(...result.data);
          totalPages = result.meta.totalPages;
          page += 1;
        } while (page <= totalPages && !controller.signal.aborted);
        const result: TaskRow[] = [];
        // Five events at a time, so many events never open dozens of requests at once.
        for (let i = 0; i < events.length; i += 5) {
          const batch = events.slice(i, i + 5);
          const lists = await Promise.all(batch.map(event => eventCache.tasks(owner, event.id, controller.signal, force)));
          if (controller.signal.aborted || owner !== user?.id) return;
          batch.forEach((event, index) => lists[index].forEach(task => result.push({ event, task })));
        }
        if (!controller.signal.aborted && owner === user?.id) setData(result);
      } catch (cause) {
        if (!controller.signal.aborted) setError(friendlyError(cause));
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const searched = useMemo(() => (data ?? []).filter(row => taskMatches(row, search)), [data, search]);
  const counts = useMemo(() => taskCounts(searched), [searched]);
  // In stage order, so the step-by-step cap cuts from the end of the list.
  const rows = useMemo(() => taskSections(searched.filter(row => filter === 'ALL' || taskStage(row.task.status) === filter)).flatMap(section => section.rows), [searched, filter]);
  const sections = useMemo(() => taskSections(rows.slice(0, shown)), [rows, shown]);
  useEffect(() => setShown(PAGE), [filter, search]);
  const filtered = filter !== 'ALL' || !!search.trim();
  const all = useMemo(() => taskCounts(data ?? []), [data]);
  const open = all.TODO + all.DOING + all.BLOCKED;
  const sub = !data ? 'Checklists for your events'
    : all.BLOCKED ? `${all.BLOCKED} blocked · ${open} open` : open ? `${open} open ${open === 1 ? 'task' : 'tasks'}` : 'All caught up';

  return (
    <Screen header={{ kind: 'back', backLabel: 'Back', title: 'Tasks', sub }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Field label="Search tasks" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search task, event or city"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <View style={{ marginTop: 10 }}>
        <ChipRow>
          {TASK_FILTERS.map(([value, label]) => <Chip key={value} label={label} count={data ? counts[value] : undefined} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!data && !error} skeleton={
        <View accessibilityLabel="Loading your tasks" style={{ gap: 12, marginTop: 20 }}><Skeleton height={20} width="30%" /><Skeleton height={84} radius={18} /><Skeleton height={84} radius={18} /></View>
      }>{() => !data ? (
        <LoadError title="Tasks didn’t load" error={error} onRetry={retry} />
      ) : (
        <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {rows.length ? (
            <>
              {sections.map(section => (
                <View key={section.key}>
                  <SectionHeading title={section.label} trailing={String(counts[section.key])} />
                  <Group>{section.rows.map(row => <TaskRowView key={row.task.id} row={row} />)}</Group>
                </View>
              ))}
              {rows.length > shown ? <View style={{ marginTop: 14 }}>
                <Button label={`Show more tasks (${rows.length - shown} left)`} variant="secondary" onPress={() => setShown(n => n + PAGE)} />
              </View> : null}
            </>
          ) : filtered ? (
            <StateView icon="search" title="No matching tasks" body="Try another search, or pick a different stage." actionLabel="Clear search and filters" onAction={() => { setFilter('ALL'); setSearch(''); }} />
          ) : (
            <StateView icon="list" title="No tasks yet" body="When you accept work at an event, its checklist of tasks shows up here." actionLabel="Open assignments" onAction={() => router.push('/assignments' as never)} />
          )}
        </>
      )}</Loadable>
    </Screen>
  );
}

/** One task: its title, the event and city, the deadline in words (red when overdue), and its status beneath. */
function TaskRowView({ row }: { row: TaskRow }) {
  const t = useTokens();
  const { task, event } = row;
  const [label, tone] = taskStatus(task.status);
  const due = taskDue(task);
  const stage = taskStage(task.status);
  const icon = stage === 'BLOCKED' ? 'alert' : stage === 'DONE' ? 'check' : stage === 'DOING' ? 'clock' : 'list';
  const [bg, fg] = stage === 'BLOCKED' ? [t.dangerBg, t.danger] : stage === 'DONE' ? [t.successBg, t.success] : stage === 'CANCELLED' ? [t.subtle, t.tertiary] : [t.tint, t.link];
  const dueColor = due.tone === 'bad' ? t.danger : due.tone === 'warn' ? t.warning : t.tertiary;
  return (
    <Pressable onPress={() => router.push(`/events/${event.id}/tasks/${task.id}` as never)} accessibilityRole="button"
      accessibilityLabel={[task.title, label, due.text, event.name].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name={icon} size={19} color={fg} /></View>
          <View style={styles.body}>
            <Text numberOfLines={2} style={[type.bodyStrong, { color: t.ink }]}>{task.title}</Text>
            <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{[event.name, event.city].filter(Boolean).join(' · ')}</Text>
            {due.text ? <Text numberOfLines={1} style={[type.sub, { color: dueColor, marginTop: 1, fontWeight: due.tone === 'neutral' ? '400' : '600' }]}>{due.text}</Text> : null}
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
  tag: { flexDirection: 'row', marginTop: 8 },
});
