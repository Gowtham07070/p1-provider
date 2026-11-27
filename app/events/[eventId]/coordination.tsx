import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EventCard, EventEmpty, EventError, EventHeading, EventLoading, EventText } from '@/components/events/EventsUI';
import { useTheme } from '@/constants/theme';
import { eventApi, type EventAssignment, type EventService, type EventTask, type ProviderEvent } from '@/services/events';
import { eventCache } from '@/services/event-cache';
import { friendlyError, normalizeApiError } from '@/services/api';
import { useAuth } from '@/providers/AuthProvider';
import { createSingleFlight, isAcceptedLead } from '@/services/event-workflow';
import { useEventRealtime } from '@/realtime/use-event-realtime';

export default function EventCoordinationScreen() {
  const { colors } = useTheme();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { user } = useAuth();
  const [event, setEvent] = useState<ProviderEvent | null>(null);
  const [assignments, setAssignments] = useState<EventAssignment[]>([]);
  const [services, setServices] = useState<EventService[]>([]);
  const [tasks, setTasks] = useState<EventTask[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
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

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!eventId || !user?.id) return;
    setError('');
    const [nextEvent, nextTasks] = await Promise.all([
      eventApi.get(eventId, { signal }), eventCache.tasks(user.id, eventId, signal),
    ]);
    if (signal?.aborted) return;
    const nextAssignments = nextEvent.assignments || [];
    const hasAcceptedLead = isAcceptedLead(nextAssignments);
    if (!hasAcceptedLead) throw new Error('Lead coordination access is no longer active.');
    setEvent(nextEvent); setAssignments(nextAssignments); setServices(nextEvent.services || []);
    const activeAssignmentIds = new Set(nextAssignments.filter((assignment) => assignment.status === 'ACCEPTED').map((assignment) => assignment.id));
    setTasks(nextTasks);
    setSelectedAssignmentId((current) => activeAssignmentIds.has(current) ? current : [...activeAssignmentIds][0] || '');
  }, [eventId, user?.id]);

  useEffect(() => {
    const controller = new AbortController(); setBusy(true); setEvent(null); setAssignments([]); setServices([]); setTasks([]);
    load(controller.signal).catch((e) => { if (!controller.signal.aborted) {
      setError(friendlyError(e));
      if ([401, 403, 404].includes(normalizeApiError(e).status)) { setEvent(null); setAssignments([]); setServices([]); setTasks([]); }
    } }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [load, reload]);
  useEventRealtime(user?.id, eventId ? [eventId] : [], () => setReload((n) => n + 1), () => { setEvent(null); setAssignments([]); setServices([]); setTasks([]); setError('Event access was revoked.'); });

  const activeAssignments = useMemo(() => assignments.filter((assignment) => assignment.status === 'ACCEPTED'), [assignments]);
  const createTask = () => {
    if (!selectedAssignmentId || !title.trim() || saving) return;
    if (dueAt.trim() && Number.isNaN(Date.parse(dueAt.trim()))) { setError('Enter the optional due date in valid ISO 8601 format.'); return; }
    Alert.alert('Create operational task?', 'Tasks are visible only to authorized providers and staff under backend rules.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Create', onPress: () => { void submission.current.run(async () => {
        setSaving(true); setError('');
        try {
          await eventApi.createTask(eventId, selectedAssignmentId, { title: title.trim(), ...(description.trim() ? { description: description.trim() } : {}), ...(dueAt.trim() ? { dueAt: dueAt.trim() } : {}) });
          eventCache.invalidateEvent(user!.id, eventId);
          setTitle(''); setDescription(''); setDueAt(''); await load();
        } catch (e) {
          setError(friendlyError(e));
          const statusCode = normalizeApiError(e).status;
          if ([401, 403, 404].includes(statusCode)) { setEvent(null); setAssignments([]); setServices([]); setTasks([]); }
          if (statusCode === 409) {
            try { await load(); }
            catch (refreshError) { setError(`${friendlyError(e)} ${friendlyError(refreshError)}`); }
          }
        }
        finally { setSaving(false); }
      }); } },
    ]);
  };

  if (busy && !event && !error) return <EventLoading />;
  if (error && !event) return <EventError message={error} onRetry={() => setReload((n) => n + 1)} />;
  if (!event) return <EventError message={error || 'Coordination view is unavailable.'} onRetry={() => setReload((n) => n + 1)} />;
  const completed = tasks.filter((task) => task.status === 'COMPLETED').length;
  const blocked = tasks.filter((task) => task.status === 'BLOCKED').length;
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={busy} onRefresh={() => setReload((n) => n + 1)} tintColor={colors.primary} />} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={[s.backText,{color:colors.primary}]}>‹  Event</Text></Pressable>
      <Text style={[s.eyebrow,{color:colors.gold}]}>ACCEPTED LEAD EVENT MANAGER</Text>
      <Text style={[s.title,{color:colors.text}]}>{event.name}</Text>
      <EventText muted>{[event.eventDate ? new Date(event.eventDate).toLocaleDateString() : null, event.city, event.venue, event.status.replaceAll('_', ' ')].filter(Boolean).join(' · ')}</EventText>
      {error ? <Text accessibilityRole="alert" style={[s.error,{color:colors.danger}]}>{error}</Text> : null}
      <EventHeading>Event services</EventHeading>
      {services.length ? services.map((service) => <EventCard key={service.id} title={service.title} detail={service.description || 'Service scope'} status={service.status} />) : <EventEmpty title="No service scopes" detail="No service scope details are currently available." />}
      <EventHeading>Provider assignments</EventHeading>
      {assignments.length ? assignments.map((assignment) => <EventCard key={assignment.id} title={assignment.provider?.businessName || (assignment.role === 'LEAD_EVENT_MANAGER' ? 'Lead event manager' : 'Service provider')} detail={assignment.eventService?.title || 'Event-level assignment'} status={assignment.status} />) : <EventEmpty title="No assignments" detail="No assignment records are available." />}
      <EventHeading>Operational task progress</EventHeading>
      <View style={s.summary}>{[`Tasks: ${tasks.length}`,`Completed: ${completed}`,`Blocked: ${blocked}`].map((label)=><Text key={label} style={[s.summaryText,{backgroundColor:colors.surface,color:colors.text,borderColor:colors.border}]}>{label}</Text>)}</View>
      {tasks.length ? tasks.map((task) => <EventCard key={task.id} title={task.title} detail={assignments.find((a) => a.id === task.assignmentId)?.provider?.businessName || 'Assigned provider'} status={task.status} onPress={() => router.push(`/events/${eventId}/tasks/${task.id}` as any)} />) : <EventEmpty title="No operational tasks" detail="No tasks are currently available for accepted assignments." />}
      <EventHeading>Create a task</EventHeading>
      <EventText muted>Task creation is available to accepted lead managers in the backend contract.</EventText>
      {activeAssignments.map((assignment) => <Pressable key={assignment.id} accessibilityRole="radio" accessibilityState={{ selected: selectedAssignmentId === assignment.id }} onPress={() => setSelectedAssignmentId(assignment.id)} style={[s.choice,{backgroundColor:colors.surface,borderColor:selectedAssignmentId===assignment.id?colors.primary:colors.border}]}><Text style={[s.choiceText,{color:colors.text}]}>{assignment.provider?.businessName || 'Accepted provider'} · {assignment.eventService?.title || assignment.role.replaceAll('_', ' ')}</Text></Pressable>)}
      <TextInput accessibilityLabel="Task title" value={title} onChangeText={setTitle} maxLength={200} placeholder="Task title" placeholderTextColor={colors.secondary} style={[s.input,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]} />
      <TextInput accessibilityLabel="Task description" value={description} onChangeText={setDescription} maxLength={5000} multiline placeholder="Description (optional)" placeholderTextColor={colors.secondary} style={[s.input,s.multiline,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]} />
      <TextInput accessibilityLabel="Task due date" value={dueAt} onChangeText={setDueAt} autoCapitalize="none" placeholder="Due date ISO 8601 (optional)" placeholderTextColor={colors.secondary} style={[s.input,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]} />
      <Pressable accessibilityRole="button" disabled={!selectedAssignmentId || !title.trim() || saving} onPress={createTask} style={[s.createButton,{backgroundColor:colors.primary},(!selectedAssignmentId || !title.trim() || saving) && s.disabled]}><Text style={[s.createText,{color:colors.onPrimary}]}>{saving ? 'Creating…' : 'Create task'}</Text></Pressable>
    </ScrollView>
  </SafeAreaView>;
}

const s = StyleSheet.create({ safe: { flex: 1 }, content: { padding: 18, gap: 9 }, back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, backText: { fontWeight: '700' }, eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1 }, title: { fontSize: 26, fontWeight: '800' }, error: {}, summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, summaryText: { padding: 10, borderRadius: 10, fontWeight: '800', borderWidth:1 }, choice: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 11, borderWidth: 1 }, choiceSelected: { borderWidth: 2 }, choiceText: { fontWeight: '600' }, input: { minHeight: 50, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12 }, multiline: { minHeight: 82, textAlignVertical: 'top', paddingTop: 12 }, createButton: { minHeight: 50, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }, createText: { fontWeight: '800' }, disabled: { opacity: 0.5 } });
