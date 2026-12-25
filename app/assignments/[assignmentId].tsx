import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { keyboardBehavior } from '@/ui/keyboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EventCard, EventError, EventHeading, EventLoading, EventText } from '@/components/events/EventsUI';
import { useTheme } from '@/constants/theme';
import { eventApi, type EventAssignment, type ProviderAssignment, type ProviderEvent } from '@/services/events';
import { friendlyError, normalizeApiError } from '@/services/api';
import { createSingleFlight } from '@/services/event-workflow';
import { useAuth } from '@/providers/AuthProvider';
import { useEventRealtime } from '@/realtime/use-event-realtime';

export default function AssignmentDetailsScreen() {
  const { colors } = useTheme();
  const { assignmentId, scope } = useLocalSearchParams<{ assignmentId: string; scope?: string }>();
  const { user } = useAuth();
  const [assignment, setAssignment] = useState<EventAssignment | ProviderAssignment | null>(null);
  const [event, setEvent] = useState<Pick<ProviderEvent, 'id' | 'name' | 'eventDate' | 'city' | 'venue'> | null>(null);
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const submission = useRef(createSingleFlight());

  const load = useCallback((signal: AbortSignal) => {
    const accountId = user?.id;
    if (!assignmentId || !accountId) { setBusy(false); return; }
    // A reload keeps what is on screen until the fresh copy arrives: clearing it would blank the page and drop its live updates.
    setBusy(true); setError('');
    (scope === 'event' ? eventApi.assignment(assignmentId, { signal }) : eventApi.providerAssignment(assignmentId, { signal })).then(async (next) => {
      if (signal.aborted || accountId !== user?.id) return;
      const nextEvent = scope === 'event'
        ? await eventApi.get(next.eventId, { signal })
        : ('event' in next ? next.event : null) ?? null;
      if (signal.aborted || accountId !== user?.id) return;
      setAssignment(next); setEvent(nextEvent);
    }).catch((e) => { if (!signal.aborted) setError(friendlyError(e)); })
      .finally(() => { if (!signal.aborted) setBusy(false); });
  }, [assignmentId, scope, user?.id]);

  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort(); }, [load, reload]);
  useEventRealtime(user?.id, assignment?.eventId ? [assignment.eventId] : [], () => setReload((n) => n + 1), () => { setAssignment(null); setEvent(null); setError('Event access was revoked.'); router.replace('/assignments' as any); });

  const accept = () => Alert.alert('Accept assignment?', 'This will make the assignment operational and allow authorized task execution.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Accept', onPress: () => { void submission.current.run(async () => {
      if (!assignment || submitting) return;
      setSubmitting(true); setError('');
      try { await eventApi.acceptAssignment(assignment.id); setReload((n) => n + 1); }
      catch (e) { setError(friendlyError(e)); if (normalizeApiError(e).status === 409) setReload((n) => n + 1); }
      finally { setSubmitting(false); }
    }); } },
  ]);

  const reject = () => { void submission.current.run(async () => {
    if (!assignment || submitting) return;
    const trimmed = reason.trim();
    if (!trimmed) { setError('A rejection reason is required.'); return; }
    setSubmitting(true); setError('');
    try {
      await eventApi.rejectAssignment(assignment.id, trimmed);
      setRejectOpen(false); setReason('');
      // Drop operational event data immediately after a terminal provider response.
      setEvent(null); setAssignment(null); router.replace('/assignments' as any);
    } catch (e) { setError(friendlyError(e)); if (normalizeApiError(e).status === 409) setReload((n) => n + 1); }
    finally { setSubmitting(false); }
  }); };

  if (busy && !assignment && !error) return <EventLoading />;
  if (error && !assignment) return <EventError message={error} onRetry={() => setReload((n) => n + 1)} />;
  if (!assignment) return <EventError message={error || 'Assignment is unavailable.'} onRetry={() => setReload((n) => n + 1)} />;

  const canRespond = scope !== 'event' && ['PENDING', 'ASSIGNED'].includes(assignment.status);
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={[s.backText,{color:colors.primary}]}>‹  Back</Text></Pressable>
      <Text style={[s.eyebrow,{color:colors.goldText}]}>ASSIGNMENT DETAILS</Text>
      <Text style={[s.title,{color:colors.text}]}>{event?.name || 'Event assignment'}</Text>
      {event ? <EventText muted>{[event.eventDate ? new Date(event.eventDate).toLocaleDateString() : null, event.city, event.venue].filter(Boolean).join(' · ')}</EventText> : null}
      <EventCard title={assignment.role === 'LEAD_EVENT_MANAGER' ? 'Lead event manager' : assignment.eventService?.title || 'Service provider'} detail={`Assigned ${new Date(assignment.assignedAt).toLocaleDateString()}`} status={assignment.status} />
      {scope === 'event' && 'responseNote' in assignment && assignment.responseNote ? <View style={[s.response,{backgroundColor:colors.surface,borderColor:colors.border}]}><EventHeading>Response note</EventHeading><Text style={[s.responseText,{color:colors.text}]}>{assignment.responseNote}</Text></View> : null}
      <EventHeading>Assignment history</EventHeading>
      {'history' in assignment && assignment.history?.length ? assignment.history.map((entry) => <EventCard key={entry.id} title={`${entry.previousStatus || 'NEW'} → ${entry.nextStatus}`} detail={`${new Date(entry.createdAt).toLocaleString()}${scope === 'event' && 'note' in entry && entry.note ? ` · ${entry.note}` : ''}`} />) : <EventText muted>No status history is available.</EventText>}
      {canRespond ? <View style={s.actions}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: submitting }} disabled={submitting} onPress={accept} style={[s.accept,{backgroundColor:colors.primary}]}><Text style={[s.actionText,{color:colors.onPrimary}]}>{submitting ? 'Please wait…' : 'Accept assignment'}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: submitting }} disabled={submitting} onPress={() => { setError(''); setRejectOpen(true); }} style={[s.reject,{backgroundColor:colors.surface,borderColor:colors.danger}]}><Text style={[s.rejectText,{color:colors.danger}]}>Reject assignment</Text></Pressable>
      </View> : null}
      {assignment.status === 'ACCEPTED' && scope !== 'event' ? <Pressable accessibilityRole="button" onPress={() => router.push(`/events/${assignment.eventId}` as any)} style={[s.accept,{backgroundColor:colors.primary}]}><Text style={[s.actionText,{color:colors.onPrimary}]}>Open event workspace</Text></Pressable> : null}
      {error ? <Text accessibilityRole="alert" style={[s.error,{color:colors.danger}]}>{error}</Text> : null}
    </ScrollView>
    <Modal visible={rejectOpen} transparent animationType="fade" onRequestClose={() => setRejectOpen(false)}>
      <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={s.modalBackdrop}>
        <View style={[s.modal,{backgroundColor:colors.background}]}>
          <Text style={[s.modalTitle,{color:colors.text}]}>Reject assignment</Text>
          <Text style={[s.modalHint,{color:colors.secondary}]}>Please provide a reason for the event team.</Text>
          <TextInput accessibilityLabel="Rejection reason" value={reason} onChangeText={setReason} multiline maxLength={2000} placeholder="Reason" placeholderTextColor={colors.secondary} style={[s.input,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]} />
          {error ? <Text accessibilityRole="alert" style={[s.error,{color:colors.danger}]}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={submitting || !reason.trim()} onPress={() => Alert.alert('Reject this assignment?', 'This action cannot be undone by your account.', [{ text: 'Keep assignment', style: 'cancel' }, { text: 'Reject', style: 'destructive', onPress: reject }])} style={[s.reject,{backgroundColor:colors.surface,borderColor:colors.danger},(submitting || !reason.trim()) && s.disabled]}><Text style={[s.rejectText,{color:colors.danger}]}>{submitting ? 'Please wait…' : 'Confirm rejection'}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => { setRejectOpen(false); setError(''); }} style={s.cancel}><Text style={[s.backText,{color:colors.primary}]}>Cancel</Text></Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </SafeAreaView>;
}

const s = StyleSheet.create({ safe: { flex: 1 }, content: { padding: 18, gap: 10 }, back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, backText: { fontWeight: '700' }, eyebrow: { fontWeight: '800', letterSpacing: 1.1, fontSize: 11 }, title: { fontSize: 26, fontWeight: '800' }, response: { borderRadius: 14, padding: 14, gap: 7, borderWidth:1 }, responseText: { lineHeight: 21 }, actions: { gap: 10, marginTop: 10 }, accept: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 13 }, actionText: { fontWeight: '800' }, reject: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 13, borderWidth: 1 }, rejectText: { fontWeight: '800' }, error: { lineHeight: 20 }, modalBackdrop: { flex: 1, justifyContent: 'center', backgroundColor: '#0008', padding: 20 }, modal: { borderRadius: 18, padding: 18, gap: 12 }, modalTitle: { fontWeight: '800', fontSize: 20 }, modalHint:{}, input: { minHeight: 110, textAlignVertical: 'top', padding: 12, borderRadius: 12, borderWidth: 1 }, cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, disabled: { opacity: 0.5 } });
