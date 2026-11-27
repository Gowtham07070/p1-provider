import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EventCard, EventEmpty, EventError, EventHeading, EventLoading, EventText } from '@/components/events/EventsUI';
import { useTheme } from '@/constants/theme';
import { eventApi, type EventAssignment, type EventMilestone, type EventService, type EventTask, type ProviderEvent } from '@/services/events';
import { eventCache } from '@/services/event-cache';
import { friendlyError, normalizeApiError } from '@/services/api';
import { useAuth } from '@/providers/AuthProvider';
import { isAcceptedLead } from '@/services/event-workflow';
import { useEventRealtime } from '@/realtime/use-event-realtime';

export default function ProviderEventScreen() {
  const { colors } = useTheme();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { user } = useAuth();
  const [event, setEvent] = useState<ProviderEvent | null>(null);
  const [assignments, setAssignments] = useState<EventAssignment[]>([]);
  const [services, setServices] = useState<EventService[]>([]);
  const [tasks, setTasks] = useState<EventTask[]>([]);
  const [milestones, setMilestones] = useState<EventMilestone[]>([]);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const firstFocus = useRef(true);
  const retry = useCallback(() => { setRefreshing(true); setReload((n) => n + 1); }, []);
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    setReload((n) => n + 1);
  }, []));

  useEffect(() => {
    const controller = new AbortController();
    const accountId = user?.id;
    setEvent(null); setAssignments([]); setServices([]); setTasks([]); setMilestones([]); setError('');
    if (!eventId || !accountId) { setBusy(false); return () => controller.abort(); }
    setBusy(true);
    Promise.all([
      eventApi.get(eventId, { signal: controller.signal }),
      eventCache.tasks(accountId, eventId, controller.signal, refreshing),
    ]).then(([e, t]) => {
      if (controller.signal.aborted || accountId !== user?.id) return;
      setEvent(e); setAssignments(e.assignments || []); setServices(e.services || []);
      setTasks(t); setMilestones(e.timeline || []);
    }).catch((e) => { if (!controller.signal.aborted) {
      setError(friendlyError(e));
      if ([401, 403, 404].includes(normalizeApiError(e).status)) { setEvent(null); setAssignments([]); setServices([]); setTasks([]); setMilestones([]); }
    } })
      .finally(() => { if (!controller.signal.aborted) { setBusy(false); setRefreshing(false); } });
    return () => controller.abort();
  }, [eventId, user?.id, reload]);
  useEventRealtime(user?.id, eventId ? [eventId] : [], () => { if (user?.id && eventId) eventCache.invalidateEvent(user.id, eventId); retry(); }, () => { setEvent(null); setAssignments([]); setServices([]); setTasks([]); setMilestones([]); setError('Event access was revoked.'); });

  if (busy && !refreshing && !event && !error) return <EventLoading />;
  if (error && !event) return <EventError message={error} onRetry={retry} />;

  const lead = isAcceptedLead(assignments);
  const ownAccepted = assignments.some((assignment) => assignment.status === 'ACCEPTED');
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <FlatList
      data={assignments}
      keyExtractor={(item) => item.id}
      contentContainerStyle={s.list}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={colors.primary} />}
      ListHeaderComponent={<View style={s.header}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={[s.backText,{color:colors.primary}]}>‹  Assignments</Text></Pressable>
        {event ? <><Text style={[s.title,{color:colors.text}]}>{event.name}</Text><EventText muted>{[event.eventDate ? new Date(event.eventDate).toLocaleDateString() : null, event.city, event.venue].filter(Boolean).join(' · ')}</EventText><View style={[s.status,{backgroundColor:colors.surface,borderColor:colors.border}]}><Text style={[s.statusText,{color:colors.primary}]}>EVENT · {event.status.replaceAll('_', ' ')}</Text></View></> : null}
        {error ? <Text accessibilityRole="alert" style={[s.error,{color:colors.danger}]}>{error}</Text> : null}
        <EventHeading>Event overview</EventHeading>
        {event ? <EventCard title="Operational summary" detail={[event.guestCount != null ? `${event.guestCount} guests` : null, `${tasks.filter((task) => task.status === 'COMPLETED').length}/${tasks.length} tasks complete`, `${milestones.filter((milestone) => milestone.status === 'COMPLETED').length}/${milestones.length} milestones complete`].filter(Boolean).join(' · ')} status={event.status} /> : null}
        <EventHeading>Assigned services and responsibilities</EventHeading>
        {services.length ? services.map((service) => <EventCard key={service.id} title={service.title} detail={service.description || 'Service scope'} status={service.status} />) : <EventEmpty title="No service scopes" detail="No service scopes are visible for this event." />}
        <EventHeading>Assignments</EventHeading>
        {lead ? <Pressable accessibilityRole="button" style={[s.coordination,{backgroundColor:colors.primary}]} onPress={() => router.push(`/events/${eventId}/coordination` as any)}><Text style={[s.coordinationText,{color:colors.onPrimary}]}>Open lead coordination</Text></Pressable> : null}
        <EventHeading>Event tasks</EventHeading>
        {ownAccepted ? null : <EventText muted>Task execution is available only after an assignment is accepted.</EventText>}
        {tasks.length ? tasks.map((task) => <EventCard key={task.id} title={task.title} detail={`${task.description ? `${task.description} · ` : ''}${task.history.length} history record${task.history.length === 1 ? '' : 's'}`} status={task.status} onPress={() => router.push(`/events/${eventId}/tasks/${task.id}` as any)} />) : <EventEmpty title="No tasks available" detail="No authorized operational tasks are currently assigned to your provider account." />}
        <EventHeading>Event milestones</EventHeading>
        {milestones.length ? milestones.map((milestone) => <EventCard key={milestone.id} title={milestone.title} detail={[milestone.description, milestone.occurredAt ? new Date(milestone.occurredAt).toLocaleDateString() : null].filter(Boolean).join(' · ') || 'Event milestone'} status={milestone.status} />) : <EventEmpty title="No milestones yet" detail="The event does not have visible milestones yet." />}
        <EventHeading>Assignment history</EventHeading>
      </View>}
      ListEmptyComponent={<EventEmpty title="No assignments" detail="No assignment records are available for this event." />}
      renderItem={({ item }) => <EventCard title={item.role === 'LEAD_EVENT_MANAGER' ? 'Lead event manager' : item.eventService?.title || services.find((service) => service.id === item.eventServiceId)?.title || 'Service provider'} detail={`Assigned ${new Date(item.assignedAt).toLocaleDateString()}${item.respondedAt ? ` · responded ${new Date(item.respondedAt).toLocaleDateString()}` : ''}`} status={item.status} onPress={() => router.push({ pathname: '/assignments/[assignmentId]', params: { assignmentId: item.id, ...(lead ? { scope: 'event' } : {}) } } as any)} />}
      ListFooterComponent={lead ? <LeadSummary assignments={assignments} /> : undefined}
    />
  </SafeAreaView>;
}

function LeadSummary({ assignments }: { assignments: EventAssignment[] }) {
  const {colors}=useTheme();
  const providers = assignments.filter((assignment) => assignment.status === 'ACCEPTED' && assignment.provider?.businessName);
  return <View style={[s.providerSummary,{backgroundColor:colors.surface,borderColor:colors.border}]}><EventHeading>Assigned provider coordination</EventHeading>{providers.length ? providers.map((assignment) => <Text key={assignment.id} style={[s.providerText,{color:colors.text}]}>{assignment.provider?.businessName} · {assignment.eventService?.title || assignment.role.replaceAll('_', ' ')}</Text>) : <Text style={[s.providerText,{color:colors.secondary}]}>No provider details are available.</Text>}</View>;
}

const s = StyleSheet.create({ safe: { flex: 1 }, list: { padding: 18, flexGrow: 1 }, header: { gap: 8, marginBottom: 12 }, back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, backText: { fontWeight: '700', fontSize: 15 }, title: { fontWeight: '800', fontSize: 26 }, status: { alignSelf: 'flex-start', borderRadius: 10, padding: 8, borderWidth:1 }, statusText: { fontWeight: '800', fontSize: 11 }, error: {}, coordination: { minHeight: 50, justifyContent: 'center', alignItems: 'center', borderRadius: 13, marginVertical: 4 }, coordinationText: { fontWeight: '800' }, providerSummary: { marginTop: 10, padding: 14, borderRadius: 14, gap: 6, borderWidth:1 }, providerText: { fontSize: 14 } });
