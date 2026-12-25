import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';
import { providerVerification, type VerificationDocument } from '@/services/provider-verification';
import { businessDocumentMissing } from '@/services/business-details.mjs';
import { VERIFICATION_DOCUMENT_TYPES, documentTypeLabel } from '@/services/document-flow.mjs';
import { Banner, Button, Cell, Group, Loadable, LoadError, Screen, SectionHeading, Skeleton, StateView, Tag, shortDate, useTokens, type Tone } from '@/ui';

/**
 * Verification and visibility: whether customers can find the business, where Keystone's check of its documents stands, and each
 * document sent. Built from the same parts as the other setup screens (back bar, grouped rows, plain-word tags, one footer action).
 */
export default function VerificationStatusScreen(){
  const t=useTokens();
  const {user}=useAuth();
  const [records,setRecords]=useState<VerificationDocument[]>([]);
  const [years,setYears]=useState<number|null>(null);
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
    if(!owner){setLoading(false);setError('Sign in to see your documents.');return()=>abort.abort()}
    void (async()=>{
      try{
        const self=await providerProfile.mine(abort.signal);
        const [documents,published]=await Promise.allSettled([
          providerVerification.records(self.id,abort.signal),
          providerVerification.published(self.id,abort.signal),
        ]);
        if(abort.signal.aborted||ownerRef.current!==owner)return;
        if(documents.status==='rejected')throw documents.reason;
        setRecords(documents.value);setYears(self.yearsInBusiness??null);
        // Fail closed: if visibility can't be checked, never show the business as visible.
        if(published.status==='fulfilled')setListed(published.value);
        else{setListed(false);setListingError("Couldn't check this. Pull down to try again.")}
      }catch(cause){
        if(!abort.signal.aborted&&ownerRef.current===owner)setError(friendlyError(cause));
      }finally{
        if(!abort.signal.aborted){setLoading(false);setRefreshing(false)}
      }
    })();
    return()=>abort.abort();
  },[user?.id,reload]));
  const refresh=()=>{setRefreshing(true);setReload(v=>v+1)};
  const upload=()=>router.push({pathname:'/(onboarding)/media',params:{purpose:'verification'}} as never);
  const replace=(documentType:string)=>router.push({pathname:'/(onboarding)/media',params:{purpose:'verification',documentType}} as never);
  const check=checkRow(records,listed);

  return (
    <Screen
      header={{kind:'back',backLabel:'Back',title:'Verification and visibility',sub:'We check your documents, then show you to customers.'}}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]}/>}
      footer={error?undefined:<Button label="Upload a document" icon="upload" onPress={upload}/>}
    >
      {error?<LoadError title="Your documents didn’t load" error={error} onRetry={refresh}/>
      :<Loadable loading={loading} skeleton={<VerificationSkeleton/>}>{()=><>
        <SectionHeading title="Can customers find you?" first/>
        <Group>
          {listed
            ?<Cell icon="eye" tone="ok" title="Yes, you're visible" sub="Customers can find and book you." trailing={<Tag label="Live" tone="ok" icon="check"/>}/>
            :<Cell icon="eye" tone="warn" title="Not yet" sub="You'll be visible after approval." trailing={<Tag label="Hidden"/>}/>}
        </Group>
        {listingError?<View style={{marginTop:12}}><Banner tone="warn" icon="alert">{listingError}</Banner></View>:null}

        <SectionHeading title="Verification"/>
        <Group>
          <Cell icon="shield" tone={check.tone} title={check.title} sub={check.sub} trailing={check.tag}/>
        </Group>

        {businessDocumentMissing(years,records)?<View style={{marginTop:12}}><Banner tone="warn" icon="doc" title="Business document required">You have {years} years of experience. Upload your business registration or GST certificate.</Banner></View>:null}

        <SectionHeading title="Your documents" trailing={records.length?String(records.length):undefined}/>
        {records.length?<Group>
          {records.map(record=>{
            const label=documentTypeLabel(record.documentType);
            const status=documentStatus(record.status);
            const canReplace=record.status!=='VERIFIED'&&VERIFICATION_DOCUMENT_TYPES.includes(record.documentType);
            return <Cell key={record.id} icon="doc" tone={status.tone} title={label} sub={documentSub(record,canReplace)}
              trailing={<Tag label={status.label} tone={status.tone}/>}
              onPress={canReplace?()=>replace(record.documentType):undefined}
              accessibilityLabel={canReplace?`Replace this document: ${label}, ${status.label}`:`${label}, ${status.label}`}/>;
          })}
        </Group>
        :<StateView icon="doc" title="No documents yet" body="Upload your business registration or GST certificate."/>}

      </>}</Loadable>}
    </Screen>
  );
}

/** Keystone's document statuses in a partner's words, always with a matching colour. */
function documentStatus(raw:string):{label:string;tone:Tone}{
  const status=String(raw||'').toUpperCase();
  if(status==='VERIFIED'||status==='APPROVED')return {label:'Approved',tone:'ok'};
  if(status==='REJECTED'||status==='DECLINED')return {label:'Fix',tone:'bad'};
  if(status==='PENDING'||status==='IN_REVIEW'||status==='SUBMITTED')return {label:'In review',tone:'warn'};
  return {label:status?status.charAt(0)+status.slice(1).toLowerCase().replaceAll('_',' '):'Unknown',tone:'brand'};
}

/** The overall check as one short row: what's happening and, in a few words, what happens next. */
function checkRow(records:VerificationDocument[],listed:boolean):{title:string;sub:string;tone:Tone;tag?:ReactNode}{
  if(listed)return {title:'Verified',sub:'Your documents are approved.',tone:'ok',tag:<Tag label="Done" tone="ok" icon="check"/>};
  if(!records.length)return {title:'Not started',sub:'Upload your documents to begin.',tone:'brand',tag:<Tag label="To do"/>};
  if(records.some(r=>documentStatus(r.status).tone==='bad'))return {title:'Fix a document',sub:'Replace the one marked Fix.',tone:'bad',tag:<Tag label="Fix" tone="bad"/>};
  if(records.some(r=>documentStatus(r.status).tone==='warn'))return {title:'In review',sub:"We're checking your documents.",tone:'warn',tag:<Tag label="In review" tone="warn"/>};
  return {title:'Approved',sub:"We'll make you visible soon.",tone:'ok',tag:<Tag label="Approved" tone="ok"/>};
}

/** One short line: when it was sent, and "Tap to replace" when it was rejected. */
function documentSub(record:VerificationDocument,canReplace:boolean){
  if(canReplace&&documentStatus(record.status).tone==='bad')return 'Rejected · Tap to replace';
  return record.submittedAt?`Sent ${shortDate(record.submittedAt)}`:undefined;
}

/** The screen's shape while it loads: three headed groups, so nothing jumps when the rows arrive. */
function VerificationSkeleton(){
  return (
    <View accessibilityLabel="Loading your documents" style={{gap:12,marginTop:4}}>
      {[1,1,2].map((rows,i)=><View key={i} style={{gap:10,marginTop:i?12:0}}>
        <Skeleton width="45%" height={20} radius={8}/>
        <Skeleton height={rows*64} radius={18}/>
      </View>)}
    </View>
  );
}
