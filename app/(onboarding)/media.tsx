import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import {
  ScanPendingError, publishPortfolioSubmission, submitVerificationDocument, uploadProviderMedia, waitUntilAvailable,
  type PickedProviderFile, type ProviderMediaRecord, type ProviderUploadContext,
} from '@/services/provider-media';
import {
  VERIFICATION_DOCUMENT_TYPES, documentTypeLabel, fileProblem, sendProblem, uploadIntent,
} from '@/services/document-flow.mjs';

type Phase='idle'|'uploading'|'scanning'|'submitting'|'done';
type Uploaded={context:ProviderUploadContext;media:ProviderMediaRecord};
type Outcome={id:string;message:string};

const phaseLabel:Record<'uploading'|'scanning'|'submitting',string>={
  uploading:'Uploading your file securely…',
  scanning:'Keystone is checking the file…',
  submitting:'Sending it to Keystone staff for review…',
};

class Stopped extends Error {}

export default function ProviderMediaSetup(){
  const {colors}=useTheme();
  const {user}=useAuth();
  const params=useLocalSearchParams<{purpose?:string;documentType?:string}>();
  const intent=useMemo(()=>uploadIntent(params),[params.purpose,params.documentType]);
  const [profile,setProfile]=useState<ProviderSelf|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadError,setLoadError]=useState('');
  const [reload,setReload]=useState(0);
  const [error,setError]=useState('');
  const [kind,setKind]=useState<ProviderUploadContext|null>(intent.context);
  const [documentType,setDocumentType]=useState<string|null>(intent.documentType);
  const [file,setFile]=useState<PickedProviderFile|null>(null);
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [uploaded,setUploaded]=useState<Uploaded|null>(null);
  const [phase,setPhase]=useState<Phase>('idle');
  const [outcome,setOutcome]=useState<Outcome|null>(null);
  const busyRef=useRef(false);
  const controllerRef=useRef<AbortController|null>(null);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;
  const busy=phase==='uploading'||phase==='scanning'||phase==='submitting';
  const locked=busy||Boolean(uploaded)||Boolean(outcome);

  useEffect(()=>{setKind(intent.context);setDocumentType(intent.documentType);},[intent.context,intent.documentType]);

  useEffect(()=>{
    const controller=new AbortController(),owner=user?.id;
    setProfile(null);setUploaded(null);setOutcome(null);setFile(null);setPhase('idle');setLoading(true);setLoadError('');setError('');
    if(!owner){setLoadError('Sign in as a Keystone partner first.');setLoading(false);return ()=>controller.abort();}
    void providerProfile.mine(controller.signal).then(next=>{
      if(ownerRef.current===owner&&!controller.signal.aborted)setProfile(next);
    }).catch(cause=>{if(ownerRef.current===owner&&!controller.signal.aborted)setLoadError(friendlyError(cause));})
      .finally(()=>{if(ownerRef.current===owner&&!controller.signal.aborted)setLoading(false);});
    return ()=>{controller.abort();controllerRef.current?.abort();};
  },[user?.id,reload]);

  const pick=async()=>{
    if(locked)return;
    setError('');
    try{
      const chosen=await DocumentPicker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true,multiple:false});
      if(chosen.canceled)return;
      const asset=chosen.assets[0];
      if(!asset?.uri||!asset.name)throw new Error('The selected file could not be opened.');
      setFile({uri:asset.uri,name:asset.name,size:asset.size,mimeType:asset.mimeType});
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to choose the file.');}
  };

  /**
   * Uploads the file (unless an earlier try already stored it), waits for the security scan, then creates the record that points at
   * the new file: a verification document for staff review, or a portfolio item. A failure keeps the stored file, so Try again resumes
   * from the step that failed instead of uploading again.
   */
  const send=async()=>{
    if(!profile||!user?.id||busyRef.current||outcome)return;
    const context=uploaded?.context??kind;
    const problem=uploaded?null:sendProblem({context,documentType,title,file});
    if(problem||!context){setError(problem??'Choose what you are uploading.');return;}
    const owner=user.id,controller=new AbortController();
    const stopIfCancelled=()=>{if(controller.signal.aborted)throw new Stopped();};
    controllerRef.current=controller;busyRef.current=true;setError('');
    let media=uploaded?.media,lastState=media?.state??'';
    try{
      if(!media){
        setPhase('uploading');
        media=await uploadProviderMedia(profile.id,context,file!,controller.signal);
        lastState=media.state;
        if(ownerRef.current===owner)setUploaded({context,media});
      }
      stopIfCancelled();
      setPhase('scanning');
      const id=media.id;
      const ready=await waitUntilAvailable(id,{signal:controller.signal,onState:state=>{
        lastState=state;
        if(ownerRef.current===owner)setUploaded(prev=>prev&&prev.media.id===id?{...prev,media:{...prev.media,state}}:prev);
      }});
      stopIfCancelled();
      setPhase('submitting');
      const saved=context==='VERIFICATION_DOCUMENT'
        ? await submitVerificationDocument(profile.id,ready.id,documentType!,description)
        : await publishPortfolioSubmission(profile.id,ready.id,title,description);
      if(ownerRef.current!==owner)return;
      setOutcome({id:saved.id,message:context==='VERIFICATION_DOCUMENT'
        ? `${documentTypeLabel(documentType)} sent. Keystone staff can now open this file for review. Your business is not verified until they approve it.`
        : 'Portfolio item saved. It becomes public only after Keystone staff approve it.'});
      setPhase('done');
    }catch(cause){
      if(ownerRef.current!==owner)return;
      setPhase('idle');
      if(controller.signal.aborted||cause instanceof Stopped){
        setError(media?'Stopped. Your file is stored; tap Try again to carry on.':'Upload stopped.');
      }else if(cause instanceof ScanPendingError){
        setError(cause.message);
      }else if(fileProblem(lastState)&&lastState){
        setUploaded(null);setFile(null);
        setError(fileProblem(lastState)!);
      }else{
        setError(friendlyError(cause));
      }
    }finally{
      if(ownerRef.current===owner)busyRef.current=false;
      if(controllerRef.current===controller)controllerRef.current=null;
    }
  };

  const confirmSend=()=>{
    if(uploaded){void send();return;}
    const problem=sendProblem({context:kind,documentType,title,file});
    if(problem){setError(problem);return;}
    Alert.alert(
      kind==='VERIFICATION_DOCUMENT'?`Send ${documentTypeLabel(documentType).toLowerCase()} for review?`:'Submit portfolio photo?',
      kind==='VERIFICATION_DOCUMENT'
        ? 'The file is stored privately. Only you and authorised Keystone staff can open it.'
        : 'The photo stays hidden until Keystone staff approve it.',
      [{text:'Cancel',style:'cancel'},{text:'Send',onPress:()=>void send()}],
    );
  };

  const cancel=()=>controllerRef.current?.abort();
  const startAnother=()=>{
    if(busyRef.current)return;
    setUploaded(null);setOutcome(null);setFile(null);setTitle('');setDescription('');setError('');setPhase('idle');
    setKind(intent.context);setDocumentType(intent.documentType);
  };

  if(loading)return <Loading label="Loading your partner profile…"/>;
  const sendTitle=uploaded?'Try again'
    : kind==='VERIFICATION_DOCUMENT'?'Upload and send for review'
    : kind==='VENDOR_PORTFOLIO'?'Upload and submit photo':'Upload';
  const heading=intent.replacing?`Replace ${documentTypeLabel(intent.documentType).toLowerCase()}`
    : intent.context==='VERIFICATION_DOCUMENT'?'Verification documents'
    : intent.context==='VENDOR_PORTFOLIO'?'Portfolio':'Portfolio & verification';
  return <SafeAreaView edges={['top']} style={{flex:1,backgroundColor:colors.background}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:spacing.lg,gap:spacing.lg,paddingBottom:spacing.xxxl}}>
      <Button title="‹ Back" tone="outline" onPress={()=>router.back()} disabled={busy}/>
      <ScreenHeader title={heading} detail="Files are stored privately and checked by Keystone before anyone can open them."/>
      {!profile?<Card>
        <Text accessibilityRole="alert" style={{color:colors.warning}}>{loadError||'Your partner profile is unavailable.'}</Text>
        <Button title="Try again" tone="outline" onPress={()=>setReload(v=>v+1)}/>
      </Card>:<>
        {error?<Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{color:colors.danger}}>{error}</Text>:null}
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>1. What are you uploading?</Text>
          {intent.context?null:<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
            {(['VERIFICATION_DOCUMENT','VENDOR_PORTFOLIO'] as const).map(value=><Button key={value}
              title={value==='VENDOR_PORTFOLIO'?'Portfolio photo':'Verification document'} tone={kind===value?'primary':'outline'}
              disabled={locked} onPress={()=>{setKind(value);setFile(null);setError('');}}/>)}
          </View>}
          {kind==='VENDOR_PORTFOLIO'?<Field label="Portfolio title" value={title} onChangeText={setTitle} maxLength={140} editable={!locked}/>:null}
          {kind==='VERIFICATION_DOCUMENT'?(intent.replacing
            ? <Text style={{color:colors.secondary,lineHeight:21}}>Document type: {documentTypeLabel(documentType)}. The new file is sent for review in place of the earlier one.</Text>
            : <>
              <Text style={{color:colors.text,fontWeight:'700'}}>Document type</Text>
              {VERIFICATION_DOCUMENT_TYPES.map(value=><Button key={value} title={documentTypeLabel(value)}
                tone={documentType===value?'primary':'outline'} disabled={locked} onPress={()=>{setDocumentType(value);setError('');}}/>)}
            </>):null}
          {kind?<Field label={kind==='VENDOR_PORTFOLIO'?'Description (optional)':'Note for the reviewer (optional)'} value={description}
            onChangeText={setDescription} editable={!locked} multiline maxLength={500}/>:null}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>2. Choose the file</Text>
          <Button title={file?'Choose a different file':'Choose a file'} onPress={()=>void pick()} tone="outline" disabled={locked||!kind}/>
          {file?<Text style={{color:colors.secondary}}>{file.name} · {file.size?Math.round(file.size/1024)+' KB':'Size unknown'}</Text>
            :<Text style={{color:colors.secondary}}>{kind==='VERIFICATION_DOCUMENT'?'A PDF or a clear photo of the document.':kind?'A photo of your work.':'Choose what you are uploading first.'}</Text>}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>3. Send to Keystone</Text>
          {outcome?<View style={{gap:9}}>
            <StatusBadge status="SUBMITTED"/>
            <Text style={{color:colors.text,lineHeight:21}}>{outcome.message}</Text>
            {intent.context?<Button title="Done" onPress={()=>router.back()}/>:null}
            <Button title="Upload another file" tone="outline" onPress={startAnother}/>
          </View>:<>
            {busy?<View accessibilityLiveRegion="polite" style={{flexDirection:'row',alignItems:'center',gap:10}}>
              <ActivityIndicator color={colors.primary}/>
              <Text style={{color:colors.text,flex:1}}>{phaseLabel[phase as keyof typeof phaseLabel]}</Text>
            </View>:null}
            {uploaded&&!busy?<Text style={{color:colors.secondary}}>Your file is stored. Try again sends it without uploading it again.</Text>:null}
            <Button title={busy?'Working…':sendTitle} onPress={confirmSend} disabled={busy||(!uploaded&&(!kind||!file))}/>
            {busy?<Button title="Cancel" tone="outline" onPress={cancel}/>:null}
            {uploaded&&!busy?<Button title="Start over with another file" tone="outline" onPress={startAnother}/>:null}
          </>}
        </Card>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
