import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { useEventRealtime } from '@/realtime/use-event-realtime';
import { friendlyError, normalizeApiError } from '@/services/api';
import { eventCache } from '@/services/event-cache';
import { createSingleFlight } from '@/services/event-workflow';
import { allowedTaskTransitions, eventApi, type EventTask, type ProviderEvent, type TaskStatus } from '@/services/events';
import { taskDue, taskStatus } from '@/services/task-view.mjs';
import { Banner, Button, Cell, Field, Group, LoadError, Screen, SectionHeading, Tag, shortDate, type, useTokens } from '@/ui';

/** What each change is called on its button, in its confirmation, and in the history. */
const ACTION: Record<TaskStatus, { button: string; ask: string; detail: string; done: string }> = {
  PENDING: { button: 'Move back to to-do', ask: 'Move this task back to to-do?', detail: '', done: 'Created' },
  IN_PROGRESS: { button: 'Start task', ask: 'Start this task?', detail: 'The team sees that you’re working on it.', done: 'Started' },
  COMPLETED: { button: 'Mark done', ask: 'Mark this task done?', detail: 'The team sees it as finished. You can’t reopen a done task.', done: 'Marked done' },
  BLOCKED: { button: 'Mark blocked', ask: 'Mark this task blocked?', detail: 'Say what’s in the way in the note, so the team can help.', done: 'Marked blocked' },
  CANCELLED: { button: 'Cancel task', ask: 'Cancel this task?', detail: 'It stops for everyone. You can’t undo this.', done: 'Cancelled' },
};

/**
 * One event task (v2): what it is and where it stands, when it is due, the event it belongs to, and its history. The next step sits in
 * the bar at the bottom (start, mark done, resume), with "Mark blocked" and "Cancel task" beside it and an optional note for the team.
 * Every change is confirmed, sent once, and checked by Keystone, which records it in the task's history.
 */
export default function TaskDetailsScreen() {
  const t = useTokens();
  const { eventId, taskId } = useLocalSearchParams<{ eventId: string; taskId: string }>();
  const { user } = useAuth();
  const [event, setEvent] = useState<ProviderEvent | null>(null);
  const [task, setTask] = useState<EventTask | null>(null);
  const [note, setNote] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState<TaskStatus | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const submission = useRef(createSingleFlight());
  const firstFocus = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    setReload((n) => n + 1);
  }, []));

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!eventId || !taskId || !user?.id) return;
    const [nextEvent, tasks] = await Promise.all([eventApi.get(eventId, { signal }), eventCache.tasks(user.id, eventId, signal)]);
    if (!signal?.aborted) { setEvent(nextEvent); setTask(tasks.find((entry) => entry.id === taskId) || null); setError(''); }
  }, [eventId, taskId, user?.id]);

  // A reload keeps what is on screen until the fresh copy arrives.
  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal).catch((e) => { if (!controller.signal.aborted) setError(friendlyError(e)); })
      .finally(() => { if (!controller.signal.aborted) { setLoaded(true); setRefreshing(false); } });
    return () => controller.abort();
  }, [refresh, reload]);
  useEventRealtime(user?.id, eventId ? [eventId] : [], () => setReload((n) => n + 1), () => { setEvent(null); setTask(null); setError('You no longer have access to this event.'); });

  const pull = () => { setRefreshing(true); setReload((n) => n + 1); };

  const changeStatus = (status: TaskStatus) => {
    const action = ACTION[status];
    const withNote = note.trim() ? `\n\nYour note goes with it: “${note.trim()}”` : '';
    Alert.alert(action.ask, `${action.detail}${withNote}`.trim() || undefined, [
      { text: 'Not now', style: 'cancel' },
      { text: action.button, style: status === 'CANCELLED' ? 'destructive' : 'default', onPress: () => { void submission.current.run(async () => {
        if (!task || saving) return;
        setSaving(status); setError('');
        try { await eventApi.updateTask(eventId, task.id, status, note.trim() || undefined); eventCache.invalidateEvent(user!.id, eventId); setNote(''); await refresh(); }
        catch (e) {
          setError(friendlyError(e));
          const statusCode = normalizeApiError(e).status;
          if ([401, 403, 404].includes(statusCode)) { setEvent(null); setTask(null); }
          if (statusCode === 409) {
            try { await refresh(); }
            catch (refreshError) { setError(`${friendlyError(e)} ${friendlyError(refreshError)}`); }
          }
        }
        finally { setSaving(null); }
      }); } },
    ]);
  };

  if (!loaded && !task && !error) return <Loading variant="detail" label="Loading task…" />;
  if (!task) return (
    <Screen header={{ kind: 'back', backLabel: 'Tasks' }}>
      <LoadError title="This task didn’t load" error={error} fallback="It may have been removed, or you may no longer be on this event." onRetry={pull} />
    </Screen>
  );

  const [label, tone] = taskStatus(task.status);
  const due = taskDue(task);
  const transitions = allowedTaskTransitions(task.status);
  // The step most people take next is the big button; blocking and cancelling stay beside it, smaller.
  const main = transitions.find((s) => s === 'COMPLETED') ?? transitions.find((s) => s === 'IN_PROGRESS') ?? null;
  const others = transitions.filter((s) => s !== main);
  const busy = saving !== null;
  const when = event?.eventDate ? shortDate(event.eventDate) : null;
  const history = [...(task.history ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const footer = transitions.length ? (
    <View style={{ gap: 10 }}>
      {main ? <Button label={saving === main ? 'Saving…' : task.status === 'BLOCKED' ? 'Resume task' : ACTION[main].button} icon={main === 'COMPLETED' ? 'check' : undefined}
        busy={saving === main} disabled={busy} onPress={() => changeStatus(main)} /> : null}
      {others.length ? (
        <View style={styles.pair}>
          {others.map((status) => (
            <Button key={status} label={saving === status ? 'Saving…' : ACTION[status].button} variant={status === 'CANCELLED' ? 'ghost' : 'secondary'} size="sm" block
              busy={saving === status} disabled={busy} style={{ flex: 1 }} onPress={() => changeStatus(status)} />
          ))}
        </View>
      ) : null}
    </View>
  ) : undefined;

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Tasks', title: task.title, sub: [event?.name, when].filter(Boolean).join(' · ') || undefined, right: <Tag label={label} tone={tone} /> }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={t.link} colors={[t.link]} />}
      footer={footer}
    >
      {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}

      {task.status === 'COMPLETED' ? (
        <Banner tone="ok" icon="check" title="Done">{due.text === 'Done' ? 'This task is finished.' : `${due.text}. Nothing more to do here.`}</Banner>
      ) : task.status === 'CANCELLED' ? (
        <Banner tone="brand" icon="info" title="Cancelled">This task was stopped. Nothing more to do here.</Banner>
      ) : task.status === 'BLOCKED' ? (
        <Banner tone="bad" icon="alert" title="Blocked">Resume it once the problem is sorted. Add a note so the team knows what changed.</Banner>
      ) : due.tone === 'bad' ? (
        <Banner tone="bad" icon="clock" title="Overdue">{due.text.replace(/^Overdue \(/, '').replace(/\)$/, '').replace(/^was/, 'It was')}. Update it so the team knows where it stands.</Banner>
      ) : due.tone === 'warn' ? (
        <Banner tone="warn" icon="clock" title={due.text}>{task.status === 'PENDING' ? 'Start it when you begin, so the team can follow along.' : 'Mark it done when it’s finished.'}</Banner>
      ) : null}

      <SectionHeading title="Details" />
      <Group>
        {event ? <Cell icon="calendar" title={event.name} sub={[when, event.city].filter(Boolean).join(' · ') || undefined} onPress={() => router.push(`/events/${event.id}` as never)} /> : null}
        <Cell icon="clock" tone={due.tone === 'bad' ? 'bad' : due.tone === 'warn' ? 'warn' : 'brand'} title={due.text || 'No deadline'} sub={task.dueAt && !['COMPLETED', 'CANCELLED'].includes(task.status) ? dueAt(task.dueAt) : undefined} />
      </Group>
      {task.description?.trim() ? (
        <>
          <SectionHeading title="What to do" />
          <Group><Text selectable style={[type.body, styles.text, { color: t.ink }]}>{task.description.trim()}</Text></Group>
        </>
      ) : null}

      {transitions.length ? (
        <>
          <SectionHeading title="Note for the team" trailing="Optional" />
          <Field label="Note for the team" hideLabel multiline lines={2} value={note} onChangeText={setNote} maxLength={2000} editable={!busy}
            placeholder={task.status === 'BLOCKED' ? 'What changed?' : 'For example: flowers delivered to the venue'} hint="Goes with your next update and shows in the history." />
        </>
      ) : null}

      <SectionHeading title="History" />
      {history.length ? (
        <Group>
          {history.map((entry, index) => (
            <View key={entry.id} style={styles.event}>
              <View style={styles.rail}>
                <View style={[styles.dot, { backgroundColor: index === 0 ? t.link : t.separator }]} />
                {index < history.length - 1 ? <View style={[styles.line, { backgroundColor: t.separator }]} /> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, paddingBottom: 14 }}>
                <Text style={[type.bodyStrong, { color: t.ink }]}>{ACTION[entry.nextStatus]?.done ?? taskStatus(entry.nextStatus)[0]}</Text>
                <Text style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{stamp(entry.createdAt)}</Text>
                {entry.note ? <Text selectable style={[type.body, { color: t.ink, marginTop: 6 }]}>“{entry.note}”</Text> : null}
              </View>
            </View>
          ))}
        </Group>
      ) : (
        <Text style={[type.sub, { color: t.secondary, marginHorizontal: 2 }]}>No updates yet.</Text>
      )}
    </Screen>
  );
}

/** "Sat 9 Jan, 6:00 pm" */
function dueAt(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return undefined;
  return `${shortDate(iso)}, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

/** "9 Jan, 6:05 pm" for a history entry. */
function stamp(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return `${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  text: { padding: 16, lineHeight: 23 },
  event: { flexDirection: 'row', gap: 12, paddingTop: 14, paddingHorizontal: 14 },
  rail: { width: 12, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  line: { width: 2, flex: 1, marginTop: 4, borderRadius: 1 },
});
