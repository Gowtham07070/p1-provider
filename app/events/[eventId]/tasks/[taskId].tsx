import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EventCard, EventError, EventHeading, EventLoading, EventText } from '@/components/events/EventsUI';
import { useTheme } from '@/constants/theme';
import { allowedTaskTransitions, eventApi, type EventTask, type ProviderEvent, type TaskStatus } from '@/services/events';
import { eventCache } from '@/services/event-cache';
import { friendlyError, normalizeApiError } from '@/services/api';
import { useAuth } from '@/providers/AuthProvider';
import { createSingleFlight } from '@/services/event-workflow';
import { useEventRealtime } from '@/realtime/use-event-realtime';

export default function TaskDetailsScreen() {
  const { colors } = useTheme();
  const { eventId, taskId } = useLocalSearchParams<{ eventId: string; taskId: string }>();
  const { user } = useAuth();
  const [event, setEvent] = useState<ProviderEvent | null>(null);
  const [task, setTask] = useState<EventTask | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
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
    setError('');
    const [nextEvent, tasks] = await Promise.all([eventApi.get(eventId, { signal }), eventCache.tasks(user.id, eventId, signal)]);
    if (!signal?.aborted) { setEvent(nextEvent); setTask(tasks.find((entry) => entry.id === taskId) || null); }
  }, [eventId, taskId, user?.id]);

  useEffect(() => {
    const controller = new AbortController(); setBusy(true); setEvent(null); setTask(null);
    refresh(controller.signal).catch((e) => { if (!controller.signal.aborted) setError(friendlyError(e)); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [refresh, reload]);
  useEventRealtime(user?.id, eventId ? [eventId] : [], () => setReload((n) => n + 1), () => { setEvent(null); setTask(null); setError('Event access was revoked.'); });

  const changeStatus = (status: TaskStatus) => Alert.alert(`Set task to ${status.replaceAll('_', ' ').toLowerCase()}?`, 'The backend will validate the transition and write the task history.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', onPress: () => { void submission.current.run(async () => {
      if (!task || saving) return;
      setSaving(true); setError('');
      try { await eventApi.updateTask(eventId, task.id, status, note); eventCache.invalidateEvent(user!.id, eventId); setNote(''); await refresh(); }
      catch (e) {
        setError(friendlyError(e));
        const statusCode = normalizeApiError(e).status;
        if ([401, 403, 404].includes(statusCode)) { setEvent(null); setTask(null); }
        if (statusCode === 409) {
          try { await refresh(); }
          catch (refreshError) { setError(`${friendlyError(e)} ${friendlyError(refreshError)}`); }
        }
      }
      finally { setSaving(false); }
    }); } },
  ]);

  if (busy && !task && !error) return <EventLoading />;
  if (error && !task) return <EventError message={error} onRetry={() => setReload((n) => n + 1)} />;
  if (!task) return <EventError message={error || 'This task is no longer available.'} onRetry={() => setReload((n) => n + 1)} />;
  const transitions = allowedTaskTransitions(task.status);
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={busy} onRefresh={() => setReload((n) => n + 1)} tintColor={colors.primary} />} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={[s.backText,{color:colors.primary}]}>‹  Event tasks</Text></Pressable>
      <Text style={[s.eyebrow,{color:colors.gold}]}>{event?.name || 'EVENT TASK'}</Text>
      <Text style={[s.title,{color:colors.text}]}>{task.title}</Text>
      <EventCard title="Current status" detail={task.description || 'No additional task description.'} status={task.status} />
      <EventText muted>{task.dueAt ? `Due ${new Date(task.dueAt).toLocaleString()}` : 'No deadline supplied by the backend.'}</EventText>
      {error ? <Text accessibilityRole="alert" style={[s.error,{color:colors.danger}]}>{error}</Text> : null}
      {transitions.length ? <>
        <EventHeading>Update status</EventHeading>
        <TextInput accessibilityLabel="Optional task update note" value={note} onChangeText={setNote} maxLength={2000} multiline placeholder="Optional update note" placeholderTextColor={colors.secondary} style={[s.input,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]} />
        {transitions.map((status) => <Pressable key={status} accessibilityRole="button" disabled={saving} onPress={() => changeStatus(status)} style={[s.statusButton,{backgroundColor:colors.primary},saving && s.disabled]}><Text style={[s.buttonText,{color:colors.onPrimary}]}>{saving ? 'Saving…' : `Mark ${status.replaceAll('_', ' ').toLowerCase()}`}</Text></Pressable>)}
      </> : <EventText muted>This task has no further backend-defined status transitions.</EventText>}
      <EventHeading>Task history</EventHeading>
      {task.history?.length ? task.history.map((entry) => <EventCard key={entry.id} title={`${entry.previousStatus || 'NEW'} → ${entry.nextStatus}`} detail={`${new Date(entry.createdAt).toLocaleString()}${entry.note ? ` · ${entry.note}` : ''}`} />) : <EventText muted>No history records are available.</EventText>}
    </ScrollView>
  </SafeAreaView>;
}

const s = StyleSheet.create({ safe: { flex: 1 }, content: { padding: 18, gap: 10 }, back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, backText: { fontWeight: '700' }, eyebrow: { fontWeight: '800', letterSpacing: 1, fontSize: 11 }, title: { fontWeight: '800', fontSize: 25 }, error: {}, input: { minHeight: 72, textAlignVertical: 'top', borderWidth: 1, borderRadius: 12, padding: 12 }, statusButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 12 }, buttonText: { fontWeight: '800' }, disabled: { opacity: 0.5 } });
