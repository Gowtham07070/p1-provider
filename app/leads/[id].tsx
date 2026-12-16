import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, ErrorState, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { leads } from '@/services/client';
import type { LeadInvitation } from '@/services/types';

type Action = 'view'|'interest'|'decline'|'clarification';
export default function LeadInvitationDetail() {
  const { id } = useLocalSearchParams<{id:string}>();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [lead,setLead] = useState<LeadInvitation>();
  const [error,setError] = useState('');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const [reload,setReload] = useState(0);
  const submitting = useRef(false);
  useFocusEffect(useCallback(()=>{
    const controller=new AbortController();
    const owner=user?.id;
    if (!id || !owner) return ()=>controller.abort();
    setError('');
    leads.get(id,{signal:controller.signal}).then(value=>{
      if (!controller.signal.aborted && owner===user?.id) setLead(value);
    }).catch(cause=>{if(!controller.signal.aborted)setError(friendlyError(cause))})
      .finally(()=>{if(!controller.signal.aborted)setRefreshing(false)});
    return ()=>controller.abort();
  },[id,user?.id,reload]));
  const refresh=()=>{setRefreshing(true);setReload(v=>v+1)};
  const action=(kind:Action)=>{
    if (!lead || busy || submitting.current) return;
    const message=note.trim();
    if (kind==='decline'||kind==='clarification') {
      if (message.length<3 || message.length>2000) {
        setError('Add a reason of at least three characters (up to 2000) to send this response.');
        return;
      }
    }
    const title={view:'Mark invitation viewed?',interest:'Express interest?',decline:'Decline this invitation?',clarification:'Request clarification?'}[kind];
    const detail={view:'Keystone will record that you viewed this lead.',interest:'Keystone will notify the customer that you are interested. This does not create a booking.',decline:'The customer will be told you cannot take this lead.',clarification:'Keystone will share your clarification request with the customer.'}[kind];
    Alert.alert(title,detail,[
      {text:'Cancel',style:'cancel'},
      {text:'Confirm',style:kind==='decline'?'destructive':'default',onPress:()=>{
        if (submitting.current) return;
        submitting.current=true;setBusy(true);setError('');
        const op=kind==='view'?leads.view(lead.id):kind==='interest'?leads.interest(lead.id,message||undefined):kind==='decline'?leads.decline(lead.id,message):leads.clarification(lead.id,message);
        void op.then(result=>{setLead(result);setNote('');refresh()})
          .catch(cause=>{setError(friendlyError(cause));if(normalizeApiError(cause).status===409)refresh()})
          .finally(()=>{submitting.current=false;setBusy(false)});
      }},
    ]);
  };
  if (!lead&&!error) return <Loading variant="detail" label="Loading invitation…"/>;
  if (!lead) return <ErrorState message={error||'Invitation unavailable.'} onRetry={refresh}/>;
  const snapshot=lead.requestSnapshot??{};
  const expired=Date.parse(lead.expiresAt)<=Date.now();
  const closed=['DECLINED','EXPIRED','CLOSED','QUOTED'].includes(lead.status);
  const canRespond=!expired&&!closed;
  const text=(key:string)=>typeof snapshot[key]==='string' ? String(snapshot[key]) : null;
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary}/>}>
      <Button title="‹ All invitations" onPress={()=>router.back()} tone="outline"/>
      <ScreenHeader title={text('eventType')||'Event request'} detail="Invitation details provided by Keystone for your business."/>
      <StatusBadge status={expired&&!closed?'EXPIRED':lead.status}/>
      {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      <Card>
        <Row label="City" value={text('city')||'Not provided'}/>
        <Row label="Event date" value={text('eventDate')?new Date(text('eventDate')!).toLocaleDateString():'Not provided'}/>
        <Row label="Locality" value={text('locality')||'Not provided'}/>
        <Row label="Invitation wave" value={String(lead.wave)}/>
        <Row label="Reply deadline" value={new Date(lead.expiresAt).toLocaleString()}/>
      </Card>
      {text('requirements')?<Card><Text style={[s.heading,{color:colors.text}]}>Requirements</Text><Text style={{color:colors.secondary}}>{text('requirements')}</Text></Card>:null}
      {canRespond ? <Card>
        <Text style={[s.heading,{color:colors.text}]}>Respond to this lead</Text>
        {lead.status==='INVITED'?<Button title="Mark viewed" onPress={()=>action('view')} disabled={busy} tone="outline"/>:null}
        <Field label="Optional note or reason" value={note} onChangeText={setNote} multiline maxLength={2000}
          placeholder="Add a reason for declining or a question for the customer" editable={!busy}/>
        {lead.status!=='INTERESTED'?<Button title="I'm interested" onPress={()=>action('interest')} disabled={busy}/>:null}
        <Button title="Ask for clarification" onPress={()=>action('clarification')} disabled={busy||note.trim().length<3} tone="outline"/>
        <Button title="Decline invitation" onPress={()=>action('decline')} disabled={busy||note.trim().length<3} tone="danger"/>
      </Card> : null}
      {!canRespond&&lead.status!=='INTERESTED'?<Card><Text style={{color:colors.secondary}}>This invitation can no longer be answered. View your enquiries for its latest state.</Text></Card>:null}
      {lead.status==='INTERESTED'&&!expired?
        <Button title="Create quotation" onPress={()=>router.push({pathname:'/quotations/create',params:{inquiryId:lead.requestId}} as never)} disabled={busy}/>
      :null}
    </ScrollView>
  </SafeAreaView>;
}
function Row({label,value}:{label:string;value:string}) {
  const {colors}=useTheme();
  return <View style={s.row}><Text style={{color:colors.secondary}}>{label}</Text><Text style={{color:colors.text,fontWeight:'700',flex:1,textAlign:'right'}}>{value}</Text></View>;
}
const s=StyleSheet.create({safe:{flex:1},content:{padding:spacing.lg,gap:spacing.md},heading:{fontSize:17,fontWeight:'800'},row:{flexDirection:'row',justifyContent:'space-between',gap:spacing.lg}});
