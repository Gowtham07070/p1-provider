import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Empty, ErrorState, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';
import { providerVerification, type VerificationDocument } from '@/services/provider-verification';
import { verificationView } from '@/services/provider-readiness.mjs';
import { VERIFICATION_DOCUMENT_TYPES, documentTypeLabel } from '@/services/document-flow.mjs';

export default function VerificationStatusScreen(){
  const {colors}=useTheme();
  const {user}=useAuth();
  const [records,setRecords]=useState<VerificationDocument[]>([]);
  const [listed,setListed]=useState(false);
  const [listingError,setListingError]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [reload,setReload]=useState(0);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;
  useFocusEffect(useCallback(()=>{
    const abort=new AbortController(),owner=user?.id;
    setError('');setListingError('');setLoading(true);
    if(!owner){setLoading(false);setError('Sign in as a provider to view document status.');return()=>abort.abort()}
    void (async()=>{
      try{
        const self=await providerProfile.mine(abort.signal);
        const [documents,published]=await Promise.allSettled([
          providerVerification.records(self.id,abort.signal),
          providerVerification.published(self.id,abort.signal),
        ]);
        if(abort.signal.aborted||ownerRef.current!==owner)return;
        if(documents.status==='rejected')throw documents.reason;
        setRecords(documents.value);
        if(published.status==='fulfilled')setListed(published.value);
        else{setListed(false);setListingError('Public listing could not be checked. Do not assume that your business is published.')}
      }catch(cause){
        if(!abort.signal.aborted&&ownerRef.current===owner)setError(friendlyError(cause));
      }finally{
        if(!abort.signal.aborted){setLoading(false);setRefreshing(false)}
      }
    })();
    return()=>abort.abort();
  },[user?.id,reload]));
  const refresh=()=>{setRefreshing(true);setReload(v=>v+1)};
  const replace=(documentType:string)=>router.push({pathname:'/(onboarding)/media',params:{purpose:'verification',documentType}} as never);
  const state=verificationView(records,listed);
  return <SafeAreaView edges={['top']} style={[styles.safe,{backgroundColor:colors.background}]}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary}/>}>
      <Button title="‹ Back to onboarding" tone="outline" onPress={()=>router.back()}/>
      <ScreenHeader title="Verification & visibility" detail="Review staff decisions on the evidence submitted by your business."/>
      {loading?<Loading label="Checking verification records…"/>:error?<ErrorState message={error} onRetry={refresh}/>:<>
        <Card>
          <Text style={[styles.heading,{color:colors.text}]}>Marketplace visibility</Text>
          <StatusBadge status={listed?'PUBLICLY LISTED':'NOT CONFIRMED PUBLIC'}/>
          <Text style={[styles.body,{color:colors.secondary}]}>{listed?'Your public provider profile is accessible to customers.':'Your provider profile is not confirmed publicly discoverable. Staff review and publication are separate from uploading documents.'}</Text>
          {listingError?<Text accessibilityRole="alert" style={{color:colors.warning}}>{listingError}</Text>:null}
          <Text style={[styles.heading,{color:colors.text}]}>Latest verification evidence</Text>
          <StatusBadge status={state.label}/>
          <Text style={[styles.body,{color:colors.secondary}]}>{state.detail}</Text>
        </Card>
        <Text style={[styles.heading,{color:colors.text}]}>Submitted documents</Text>
        {records.length?records.map(record=><Card key={record.id}>
          <Text style={[styles.doc,{color:colors.text}]}>{documentTypeLabel(record.documentType)}</Text>
          <StatusBadge status={record.status}/>
          {record.submittedAt?<Text style={{color:colors.secondary}}>Submitted {new Date(record.submittedAt).toLocaleDateString('en-IN')}</Text>:null}
          {record.reviewedAt?<Text style={{color:colors.secondary}}>Reviewed {new Date(record.reviewedAt).toLocaleDateString('en-IN')}</Text>:null}
          {record.notes?<Text style={[styles.body,{color:colors.secondary}]}>Your submitted note: {record.notes}</Text>:null}
          {record.status!=='VERIFIED'&&VERIFICATION_DOCUMENT_TYPES.includes(record.documentType)
            ?<Button title="Replace this document" tone="outline" onPress={()=>replace(record.documentType)}/>:null}
        </Card>):<Empty title="No verification documents" detail="Submit your business evidence for staff review. Publication is not automatic."/>}
      </>}
      <Button title="Upload a document" onPress={()=>router.push({pathname:'/(onboarding)/media',params:{purpose:'verification'}} as never)}/>
      <Button title="Edit business details" tone="outline" onPress={()=>router.push('/(onboarding)/business' as never)}/>
      <Button title="Set business location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      <Button title="Manage services & coverage" tone="outline" onPress={()=>router.push('/(onboarding)/services' as never)}/>
      <Text style={[styles.body,{color:colors.secondary}]}>Only Keystone staff can approve verification and publication. Document statuses do not imply a booking or payment capability.</Text>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
 safe:{flex:1},content:{padding:spacing.lg,paddingBottom:spacing.xxl,gap:spacing.lg},
 heading:{fontSize:18,fontWeight:'800'},doc:{fontSize:16,fontWeight:'800'},body:{fontSize:14,lineHeight:21},
});
