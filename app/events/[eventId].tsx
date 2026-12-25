import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { useEventRealtime } from '@/realtime/use-event-realtime';
import { friendlyError, normalizeApiError } from '@/services/api';
import { assignmentStatus } from '@/services/assignment-view.mjs';
import { eventCache } from '@/services/event-cache';
import { isAcceptedLead } from '@/services/event-workflow';
import { eventApi, type EventAssignment, type EventMilestone, type EventService, type EventTask, type ProviderEvent } from '@/services/events';
import { taskDue, taskStage, taskStatus, TASK_STAGES } from '@/services/task-view.mjs';
import { Banner, Cell, Group, Icon, LoadError, Screen, SectionHeading, Tag, shortDate, type, useTokens } from '@/ui';

const EVENT_STATUS: Record<string, [string, 'brand' | 'ok' | 'warn' | 'bad' | 'neutral']> = {
  CONFIRMED: ['Confirmed', 'ok'], PLANNING: ['Planning', 'brand'], IN_PROGRESS: ['Happening now', 'brand'], COMPLETED: ['Completed', 'neutral'], CANCELLED: ['Cancelled', 'bad'],
};
const STAGE_ORDER = TASK_STAGES.map(([key]) => key);

/**
 * One event (v2), built around the partner's work on it: their tasks first (with progress, blocked and overdue ones on top), then the
 * services they provide, the plan for the day, and their assignments. The lead manager also gets a way into coordinating the event.
 */
export default function ProviderEventScreen() {
  const t = useTokens();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { user } = useAuth();
  const [event, setEvent] = useState<ProviderEvent | null>(null);
  const [assignments, setAssignments] = useState<EventAssignment[]>([]);
  const [services, setServices] = useState<EventService[]>([]);
  const [tasks, setTasks] = useState<EventTask[]>([]);
  const [milestones, setMilestones] = useState<EventMilestone[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const firstFocus = useRef(true);
  const retry = useCallback(() => { setRefreshing(true); setReload((n) => n + 1); }, []);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    setReload((n) => n + 1);
  }, []));

  // A reload keeps what is on screen until the fresh copy arrives; only losing access clears it.
  useEffect(() => {
    const controller = new AbortController();
    const accountId = user?.id;
    if (!eventId || !accountId) { setLoaded(true); return () => controller.abort(); }
    Promise.all([
      eventApi.get(eventId, { signal: controller.signal }),
      eventCache.tasks(accountId, eventId, controller.signal, refreshing),
    ]).then(([e, t]) => {
      if (controller.signal.aborted || accountId !== user?.id) return;
      setEvent(e); setAssignments(e.assignments || []); setServices(e.services || []);
      setTasks(t); setMilestones(e.timeline || []); setError('');
    }).catch((e) => { if (!controller.signal.aborted) {
      setError(friendlyError(e));
      if ([401, 403, 404].includes(normalizeApiError(e).status)) { setEvent(null); setAssignments([]); setServices([]); setTasks([]); setMilestones([]); }
    } })
      .finally(() => { if (!controller.signal.aborted) { setLoaded(true); setRefreshing(false); } });
    return () => controller.abort();
  }, [eventId, user?.id, reload]);
  useEventRealtime(user?.id, eventId ? [eventId] : [], () => { if (user?.id && eventId) eventCache.invalidateEvent(user.id, eventId); retry(); }, () => { setEvent(null); setAssignments([]); setServices([]); setTasks([]); setMilestones([]); setError('You no longer have access to this event.'); });

  if (!loaded && !event && !error) return <Loading variant="detail" label="Loading event…" />;
  if (!event) return (
    <Screen header={{ kind: 'back', backLabel: 'Back' }}>
      <LoadError title="This event didn’t load" error={error} fallback="It may have been removed, or you may no longer be on this event." onRetry={retry} />
    </Screen>
  );

  const lead = isAcceptedLead(assignments);
  const ownAccepted = assignments.some((assignment) => assignment.status === 'ACCEPTED');
  const [statusLabel, statusTone] = EVENT_STATUS[event.status] ?? ['Being planned', 'brand'];
  const open = tasks.filter((task) => !['COMPLETED', 'CANCELLED'].includes(task.status));
  const counted = tasks.filter((task) => task.status !== 'CANCELLED');
  const done = counted.filter((task) => task.status === 'COMPLETED').length;
  const overdue = open.filter((task) => taskDue(task).tone === 'bad').length;
  const blocked = open.filter((task) => task.status === 'BLOCKED').length;
  // Blocked, then in progress, then to do (soonest due first), then done and cancelled.
  const sorted = [...tasks].sort((a, b) => STAGE_ORDER.indexOf(taskStage(a.status)) - STAGE_ORDER.indexOf(taskStage(b.status))
    || (Date.parse(a.dueAt ?? '') || Infinity) - (Date.parse(b.dueAt ?? '') || Infinity));
  const place = [event.venue, event.locality, event.city].filter(Boolean).join(', ');

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Back', title: event.name, sub: [event.eventDate ? shortDate(event.eventDate) : null, event.city].filter(Boolean).join(' · ') || undefined,
        right: <Tag label={statusLabel} tone={statusTone} /> }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}
    >
      {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}
      {blocked || overdue ? (
        <Banner tone="bad" icon="alert" title={[blocked ? `${blocked} blocked` : null, overdue ? `${overdue} overdue` : null].filter(Boolean).join(' · ')}>
          Update {blocked + overdue === 1 ? 'it' : 'them'} so the team knows where things stand.
        </Banner>
      ) : null}

      <SectionHeading title={tasks.length ? `Your tasks (${open.length} open)` : 'Your tasks'} />
      {counted.length ? (
        <View style={[styles.progress, { backgroundColor: t.surface, borderColor: t.edge }]}>
          <View style={styles.progressTop}>
            <Text style={[type.bodyStrong, { color: t.ink }]}>{done} of {counted.length} done</Text>
            <Text style={[type.sub, { color: t.secondary }]}>{Math.round((done / counted.length) * 100)}%</Text>
          </View>
          <View style={[styles.track, { backgroundColor: t.subtle }]}>
            <View style={[styles.fill, { backgroundColor: done === counted.length ? t.success : t.link, width: `${(done / counted.length) * 100}%` }]} />
          </View>
        </View>
      ) : null}
      {sorted.length ? (
        <Group>{sorted.map((task) => <TaskRow key={task.id} task={task} onPress={() => router.push(`/events/${eventId}/tasks/${task.id}` as never)} />)}</Group>
      ) : (
        <View style={[styles.empty, { borderColor: t.separator }]}>
          <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>
            {ownAccepted ? 'No tasks for you yet. Keystone or the lead manager adds them as the event is planned.' : 'Tasks appear here once you accept your assignment for this event.'}
          </Text>
        </View>
      )}

      {lead ? (
        <>
          <SectionHeading title="You’re the lead manager" />
          <Group>
            <Cell icon="users" title="Coordinate the event" sub="Every partner’s work and tasks, and add tasks for them" onPress={() => router.push(`/events/${eventId}/coordination` as never)} />
          </Group>
        </>
      ) : null}

      <SectionHeading title="Event" />
      <Group>
        <Cell icon="calendar" title={event.eventDate ? fullDate(event.eventDate) : 'Date not set yet'} />
        <Cell icon="pin" title={place || 'Place not shared yet'} />
        {event.guestCount != null ? <Cell icon="users" title={`${event.guestCount} guests`} /> : null}
      </Group>

      {services.length ? (
        <>
          <SectionHeading title="Your work on this event" />
          <Group>{services.map((service) => <Cell key={service.id} icon="briefcase" title={service.title} sub={service.description || undefined} />)}</Group>
        </>
      ) : null}

      {milestones.length ? (
        <>
          <SectionHeading title="Plan for the day" trailing={`${milestones.filter((m) => m.status === 'COMPLETED').length}/${milestones.length}`} />
          <Group>
            {[...milestones].sort((a, b) => a.sortOrder - b.sortOrder).map((milestone) => {
              const finished = milestone.status === 'COMPLETED';
              return (
                <View key={milestone.id} style={styles.milestone}>
                  <View style={[styles.check, finished ? { backgroundColor: t.success, borderColor: t.success } : { borderColor: milestone.status === 'IN_PROGRESS' ? t.link : t.controlEdge }]}>
                    {finished ? <Icon name="check" size={14} color="#fff" strokeWidth={3} /> : null}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[type.body, { color: milestone.status === 'CANCELLED' ? t.tertiary : t.ink, textDecorationLine: milestone.status === 'CANCELLED' ? 'line-through' : 'none' }]}>{milestone.title}</Text>
                    {milestone.description || milestone.occurredAt ? (
                      <Text style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{[milestone.description, milestone.occurredAt ? shortDate(milestone.occurredAt) : null].filter(Boolean).join(' · ')}</Text>
                    ) : null}
                  </View>
                  {milestone.status === 'IN_PROGRESS' ? <Tag label="Now" tone="brand" /> : null}
                </View>
              );
            })}
          </Group>
        </>
      ) : null}

      {assignments.length ? (
        <>
          <SectionHeading title={lead ? 'Assignments on this event' : 'Your assignment'} />
          <Group>
            {assignments.map((item) => {
              const [label] = assignmentStatus(item.status);
              const job = item.role === 'LEAD_EVENT_MANAGER' ? 'Lead event manager' : item.eventService?.title || services.find((service) => service.id === item.eventServiceId)?.title || 'Service partner';
              return (
                <Cell key={item.id} icon={item.role === 'LEAD_EVENT_MANAGER' ? 'star' : 'briefcase'} title={lead && item.provider?.businessName ? `${item.provider.businessName} · ${job}` : job}
                  sub={`${label} · assigned ${shortDate(item.assignedAt) ?? ''}`.trim()}
                  onPress={() => router.push({ pathname: '/assignments/[assignmentId]', params: { assignmentId: item.id, ...(lead ? { scope: 'event' } : {}) } } as never)} />
              );
            })}
          </Group>
        </>
      ) : null}
    </Screen>
  );
}

/** One task: its title with the status on the right, and when it is due (red when overdue). */
function TaskRow({ task, onPress }: { task: EventTask; onPress: () => void }) {
  const t = useTokens();
  const [label, tone] = taskStatus(task.status);
  const due = taskDue(task);
  const closed = task.status === 'COMPLETED' || task.status === 'CANCELLED';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[task.title, label, due.text].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.mark, closed ? { backgroundColor: task.status === 'COMPLETED' ? t.success : t.subtle, borderColor: 'transparent' } : { borderColor: task.status === 'BLOCKED' ? t.danger : t.controlEdge }]}>
            {task.status === 'COMPLETED' ? <Icon name="check" size={13} color="#fff" strokeWidth={3} /> : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={[type.bodyStrong, { color: closed ? t.secondary : t.ink }]}>{task.title}</Text>
            {due.text ? <Text style={[type.sub, { color: due.tone === 'bad' ? t.danger : due.tone === 'warn' ? t.warning : t.secondary, marginTop: 2 }]}>{due.text}</Text> : null}
          </View>
          <Tag label={label} tone={tone} />
          <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

/** "Saturday, 9 January 2027" */
function fullDate(iso: string) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? 'Date not set yet' : at.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const styles = StyleSheet.create({
  progress: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  progressTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, paddingVertical: 18, paddingHorizontal: 16 },
});
