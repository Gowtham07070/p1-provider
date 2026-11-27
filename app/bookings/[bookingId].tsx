import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, ErrorState, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { FinancialSummary, QuotationItemRow, StatusTimeline, money } from '@/components/commerce/CommerceUI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { bookings } from '@/services/client';
import type { Booking } from '@/services/types';

export default function BookingDetail() {
  const { bookingId } = useLocalSearchParams<{bookingId:string}>();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [data, setData] = useState<Booking>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const submitting = useRef(false);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!bookingId || !owner) return () => controller.abort();
    setError('');
    bookings.get(bookingId, { signal: controller.signal })
      .then(row => { if (!controller.signal.aborted && owner === user?.id) setData(row); })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [bookingId, user?.id, reload]));

  const refresh = () => { setRefreshing(true); setReload(count => count + 1); };
  const act = (kind:'accept'|'decline') => {
    if (!bookingId || busy || submitting.current) return;
    const reason = declineReason.trim();
    if (kind === 'decline' && (reason.length < 3 || reason.length > 2000)) {
      setError('Enter a reason of at least three characters to decline this request.');
      return;
    }
    Alert.alert(
      kind === 'accept' ? 'Accept provider request?' : 'Decline provider request?',
      kind === 'accept'
        ? 'Accepting commits your availability. This is NOT a confirmed or paid booking.'
        : 'Declining releases the request. Your reason will be recorded.',
      [
        { text: 'Keep request', style: 'cancel' },
        { text: kind === 'accept' ? 'Accept request' : 'Decline request', style: kind === 'decline' ? 'destructive' : 'default',
          onPress: async () => {
            if (submitting.current) return;
            submitting.current = true; setBusy(true); setError('');
            try {
              const updated = kind === 'accept' ? await bookings.accept(bookingId) : await bookings.decline(bookingId, reason);
              setData(updated); setDeclineReason(''); refresh();
            } catch (cause) {
              setError(friendlyError(cause));
              if (normalizeApiError(cause).status === 409) refresh();
            } finally { submitting.current = false; setBusy(false); }
          } },
      ],
    );
  };

  if (!data && !error) return <Loading label="Loading booking…" />;
  if (!data) return <ErrorState message={error || 'This booking is unavailable.'} onRetry={refresh} />;
  const quote = data.acceptedQuotation;
  const awaitingResponse = data.status === 'AWAITING_VENDOR' && data.providerStatus === 'PENDING';
  const history = data.history ?? data.histories?.map(item => ({ id:item.id, nextStatus:item.toStatus, reason:item.reason, createdAt:item.createdAt })) ?? [];
  return <SafeAreaView style={[s.safe, { backgroundColor: colors.background }]} edges={['top']}>
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
      <Text accessibilityRole="button" onPress={() => router.back()} style={[s.back, { color: colors.primary }]}>‹  Bookings</Text>
      <ScreenHeader title={data.reference || `Booking ${data.id.slice(0,8)}`} detail="Provider request and commitment status." />
      <StatusBadge status={data.status} />
      {error ? <Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text> : null}
      <Card>
        <Row label="Event date" value={data.eventDate ? new Date(data.eventDate).toLocaleDateString() : 'Not provided'} />
        <Row label="Location" value={data.location || data.city || 'Not provided'} />
        <Row label="Amount" value={data.agreedAmount ? money(data.agreedAmount, data.currency) : 'Not provided'} />
        <Row label="Commitment" value={data.providerStatus ?? 'Not available'} />
      </Card>
      {awaitingResponse ? <Card>
        <Text style={[s.heading,{color:colors.text}]}>Respond to this request</Text>
        <Text style={{color:colors.secondary}}>Accepting confirms your availability only. It does not confirm a customer payment.</Text>
        <Button title={busy ? 'Working…' : 'Accept request'} onPress={() => act('accept')} disabled={busy} />
        <Text style={{color:colors.secondary}}>Decline reason</Text>
        <TextInput accessibilityLabel="Reason for declining" value={declineReason} onChangeText={setDeclineReason}
          placeholder="Explain why you cannot take this booking" multiline maxLength={2000}
          editable={!busy} style={[s.input,{color:colors.text,borderColor:colors.secondary}]} />
        <Button title="Decline request" onPress={() => act('decline')} disabled={busy || declineReason.trim().length < 3} />
      </Card> : null}
      {data.status === 'AWAITING_PAYMENT' ? <Card>
        <Text style={[s.heading,{color:colors.text}]}>Awaiting payment verification</Text>
        <Text style={{color:colors.secondary}}>Your availability has been accepted. The booking is not confirmed and no payment is recorded as successful here.</Text>
      </Card> : null}
      {quote ? <>
        <Text style={[s.heading,{color:colors.text}]}>Accepted quotation</Text>
        {quote.items?.map(item => <QuotationItemRow key={item.id || item.title} item={item} />)}
        <FinancialSummary quotation={quote} />
      </> : null}
      {history.length ? <>
        <Text style={[s.heading,{color:colors.text}]}>Status history</Text>
        <StatusTimeline entries={history.map((item,index) => ({
          id:item.id || ('_id' in item ? String(item._id) : String(index)),
          label:item.nextStatus.replaceAll('_',' '),
          detail:[new Date(item.createdAt).toLocaleString(),item.reason].filter(Boolean).join(' · '),
        }))} />
      </> : null}
    </ScrollView>
  </SafeAreaView>;
}
function Row({label,value}:{label:string;value:string}) {
  const {colors}=useTheme();
  return <View style={s.row}><Text style={{color:colors.secondary}}>{label}</Text><Text style={{color:colors.text,fontWeight:'700',flex:1,textAlign:'right'}}>{value}</Text></View>;
}
const s=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.lg,gap:spacing.md},
  back:{minHeight:44,textAlignVertical:'center',fontWeight:'800'},
  heading:{fontSize:18,fontWeight:'900',marginTop:spacing.sm},
  row:{flexDirection:'row',justifyContent:'space-between',gap:spacing.lg},
  input:{minHeight:92,borderWidth:1,borderRadius:12,padding:12,textAlignVertical:'top'},
});
