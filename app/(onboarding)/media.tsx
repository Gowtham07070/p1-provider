import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import {
  getProviderMediaStatus, publishPortfolioSubmission, requestProviderMediaScan,
  submitVerificationDocument, uploadProviderMedia,
  type PickedProviderFile, type ProviderMediaRecord, type ProviderUploadContext,
} from '@/services/provider-media';

const kinds:ProviderUploadContext[]=['VENDOR_PORTFOLIO','VERIFICATION_DOCUMENT'];
const documentTypes=['GST_CERTIFICATE','BUSINESS_REGISTRATION','OTHER'];
export default function ProviderMediaSetup(){
  const {colors}=useTheme();
  const {user}=useAuth();
  const [profile,setProfile]=useState<ProviderSelf|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [kind,setKind]=useState<ProviderUploadContext>('VENDOR_PORTFOLIO');
  const [file,setFile]=useState<PickedProviderFile|null>(null);
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [documentType,setDocumentType]=useState('GST_CERTIFICATE');
  const [pending,setPending]=useState<{kind:ProviderUploadContext;media:ProviderMediaRecord}|null>(null);
  const [submitted,setSubmitted]=useState<{id:string;message:string}|null>(null);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const controllerRef=useRef<AbortController|null>(null);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;

  useEffect(()=>{
    const controller=new AbortController(),owner=user?.id;
    setProfile(null);setPending(null);setSubmitted(null);setFile(null);setLoading(true);setError('');
    if(!owner){setError('Sign in as a Keystone provider first.');setLoading(false);return ()=>controller.abort();}
    void providerProfile.mine(controller.signal).then(next=>{
      if(ownerRef.current===owner&&!controller.signal.aborted)setProfile(next);
    }).catch(cause=>{if(ownerRef.current===owner&&!controller.signal.aborted)setError(friendlyError(cause));})
      .finally(()=>{if(ownerRef.current===owner&&!controller.signal.aborted)setLoading(false);});
    return ()=>{controller.abort();controllerRef.current?.abort();};
  },[user?.id]);

  const pick=async()=>{
    if(busyRef.current||pending||submitted)return;
    setError('');
    try{
      const chosen=await DocumentPicker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true,multiple:false});
      if(chosen.canceled)return;
      const asset=chosen.assets[0];
      if(!asset?.uri||!asset.name)throw new Error('The selected file could not be opened.');
      setFile({uri:asset.uri,name:asset.name,size:asset.size,mimeType:asset.mimeType});
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to choose the file.');}
  };

  const upload=async()=>{
    if(!profile||!file||pending||busyRef.current||!user?.id)return;
    if(kind==='VENDOR_PORTFOLIO'&&title.trim().length<3){setError('Enter a portfolio title of at least three characters.');return;}
    const owner=user.id,controller=new AbortController();
    controllerRef.current=controller;busyRef.current=true;setBusy(true);setError('');
    try{
      const media=await uploadProviderMedia(profile.id,kind,file,controller.signal);
      if(ownerRef.current!==owner||controller.signal.aborted)return;
      setPending({kind,media});
      if(media.state!=='AVAILABLE')setError('File stored privately; security scanning is still in progress. Do not submit until the status is AVAILABLE.');
    }catch(cause){if(ownerRef.current===owner&&!controller.signal.aborted)setError(friendlyError(cause));}
    finally{if(ownerRef.current===owner){busyRef.current=false;setBusy(false);}if(controllerRef.current===controller)controllerRef.current=null;}
  };

  const recheck=async()=>{
    if(!pending||busyRef.current)return;
    const owner=user?.id;busyRef.current=true;setBusy(true);setError('');
    try{
      const media=pending.media.state==='QUARANTINED'
        ? await requestProviderMediaScan(pending.media.id)
        : await getProviderMediaStatus(pending.media.id);
      if(ownerRef.current!==owner)return;
      setPending(prev=>prev&&prev.media.id===media.id?{...prev,media}:prev);
      if(media.state!=='AVAILABLE')setError(`Security review is not complete. Current state: ${media.state}`);
    }catch(cause){if(ownerRef.current===owner)setError(friendlyError(cause));}
    finally{busyRef.current=false;setBusy(false);}
  };

  const submit=async()=>{
    if(!profile||!pending||pending.media.state!=='AVAILABLE'||busyRef.current||!user?.id)return;
    const owner=user.id;
    busyRef.current=true;setBusy(true);setError('');
    try{
      const outcome=pending.kind==='VENDOR_PORTFOLIO'
        ? await publishPortfolioSubmission(profile.id,pending.media.id,title,description)
        : await submitVerificationDocument(profile.id,pending.media.id,documentType,description);
      if(ownerRef.current!==owner)return;
      setSubmitted({
        id:outcome.id,
        message:pending.kind==='VENDOR_PORTFOLIO'
          ? 'Portfolio item saved. It will be public only after Keystone staff approval.'
          : 'Private verification document submitted for Keystone review. Your business is not yet verified.',
      });
    }catch(cause){if(ownerRef.current===owner)setError(friendlyError(cause));}
    finally{busyRef.current=false;setBusy(false);}
  };
  const confirmSubmit=()=>Alert.alert(
    kind==='VENDOR_PORTFOLIO'?'Submit portfolio item?':'Submit private verification document?',
    'Keystone will store this under your provider account. Staff review is required before any approval.',
    [{text:'Cancel',style:'cancel'},{text:'Submit',onPress:()=>void submit()}],
  );
  const startAnother=()=>{
    if(busyRef.current)return;
    setPending(null);setSubmitted(null);setFile(null);setTitle('');setDescription('');setError('');
  };
  if(loading)return <Loading label="Loading provider media setup…"/>;
  return <SafeAreaView edges={['top']} style={{flex:1,backgroundColor:colors.background}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:spacing.lg,gap:spacing.lg,paddingBottom:spacing.xxxl}}>
      <Button title="‹ Back to provider profile" tone="outline" onPress={()=>router.back()} disabled={busy}/>
      <ScreenHeader title="Portfolio & verification" detail="Private file uploads with Keystone scanning and staff review."/>
      {!profile?<Card><Text style={{color:colors.warning}}>Your provider profile is unavailable. Sign in or retry.</Text></Card>:<>
        <Card><Text style={{color:colors.secondary,lineHeight:22}}>
          Portfolio images stay hidden until approved. Verification documents stay private to you and authorized Keystone staff.
          A successful upload is not verification or publication.
        </Text></Card>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>1. Choose purpose and details</Text>
          <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
            {kinds.map(value=><Button key={value} title={value==='VENDOR_PORTFOLIO'?'Portfolio':'Verification'} tone={kind===value?'primary':'outline'}
              disabled={busy||Boolean(pending)||Boolean(submitted)} onPress={()=>{setKind(value);setFile(null);setError('');}}/>)}
          </View>
          {kind==='VENDOR_PORTFOLIO'
            ? <Field label="Portfolio title" value={title} onChangeText={setTitle} maxLength={140} editable={!busy&&!pending}/>
            : <>
              <Text style={{color:colors.text,fontWeight:'700'}}>Document type</Text>
              {documentTypes.map(value=><Button key={value} title={value.replaceAll('_',' ')} tone={documentType===value?'primary':'outline'}
                disabled={busy||Boolean(pending)} onPress={()=>setDocumentType(value)}/>)}
            </>}
          <Field label={kind==='VENDOR_PORTFOLIO'?'Portfolio description (optional)':'Review notes (optional)'} value={description}
            onChangeText={setDescription} editable={!busy&&!pending} multiline maxLength={500}/>
          <Button title={file?'Choose a different file':'Choose a file'} onPress={()=>void pick()} tone="outline" disabled={busy||Boolean(pending)||Boolean(submitted)}/>
          {file?<Text style={{color:colors.secondary}}>{file.name} · {file.size?Math.round(file.size/1024)+' KB':'Size unknown'} · {file.mimeType??'Unknown type'}</Text>:null}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>2. Upload securely</Text>
          <Button title={busy?'Processing…':'Upload and scan'} disabled={busy||!file||Boolean(pending)||Boolean(submitted)}
            onPress={()=>void upload()}/>
          {pending?<View style={{gap:10}}>
            <StatusBadge status={pending.media.state}/>
            <Text style={{color:colors.secondary}}>Keystone media ID: {pending.media.id}</Text>
            <Button title="Check / request security scan" tone="outline" onPress={()=>void recheck()} disabled={busy||Boolean(submitted)}/>
          </View>:null}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>3. Submit for review</Text>
          <Text style={{color:colors.secondary}}>This step is available only after Keystone marks the uploaded file AVAILABLE.</Text>
          <Button title={submitted?'Submitted to Keystone':'Submit for staff review'} onPress={confirmSubmit}
            disabled={busy||!pending||pending.media.state!=='AVAILABLE'||Boolean(submitted)}/>
          {submitted?<View style={{gap:9}}>
            <StatusBadge status="SUBMITTED"/>
            <Text style={{color:colors.text}}>{submitted.message}</Text>
            <Text style={{color:colors.secondary}}>Reference: {submitted.id}</Text>
            <Button title="Upload another file" tone="outline" onPress={startAnother}/>
          </View>:null}
        </Card>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
