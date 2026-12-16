import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { ProgressBar } from '@/ui';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import {
  ScanPendingError, publishPortfolioSubmission, submitVerificationDocument, uploadProviderMedia, waitUntilAvailable,
  type PickedProviderFile, type ProviderMediaRecord, type ProviderUploadContext,
} from '@/services/provider-media';
import {
  MAX_PORTFOLIO_BATCH, VERIFICATION_DOCUMENT_TYPES, documentTypeLabel, fileProblem, mergePicked, photoFiles, portfolioItemTitle, sendProblem, uploadIntent,
} from '@/services/document-flow.mjs';

type Step='waiting'|'uploading'|'scanning'|'submitting'|'done'|'failed';
/** One chosen file on its way to Keystone. `media` is kept once stored, so Try again resumes from the step that failed instead of uploading again. */
type Job={key:string;file:PickedProviderFile;title:string;context:ProviderUploadContext;step:Step;media?:ProviderMediaRecord;error?:string};
type Outcome={message:string};

const stepLabel:Record<Step,string>={
  waiting:'Waiting', uploading:'Uploading…', scanning:'Checking…', submitting:'Sending…', done:'Sent', failed:'Not sent',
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
  const [files,setFiles]=useState<PickedProviderFile[]>([]);
  const [title,setTitle]=useState('');
  const [description,setDescription]=useState('');
  const [jobs,setJobs]=useState<Job[]>([]);
  const [busy,setBusy]=useState(false);
  const [outcome,setOutcome]=useState<Outcome|null>(null);
  const jobsRef=useRef<Job[]>([]);
  const busyRef=useRef(false);
  const controllerRef=useRef<AbortController|null>(null);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;
  const portfolio=kind==='VENDOR_PORTFOLIO';
  const started=jobs.length>0;
  const locked=busy||started||Boolean(outcome);

  const putJobs=(next:Job[])=>{jobsRef.current=next;setJobs(next);};
  const patchJob=(key:string,changes:Partial<Job>)=>putJobs(jobsRef.current.map(job=>job.key===key?{...job,...changes}:job));

  useEffect(()=>{setKind(intent.context);setDocumentType(intent.documentType);},[intent.context,intent.documentType]);

  useEffect(()=>{
    const controller=new AbortController(),owner=user?.id;
    setProfile(null);putJobs([]);setOutcome(null);setFiles([]);setBusy(false);setLoading(true);setLoadError('');setError('');
    if(!owner){setLoadError('Sign in as a Keystone partner first.');setLoading(false);return ()=>controller.abort();}
    void providerProfile.mine(controller.signal).then(next=>{
      if(ownerRef.current===owner&&!controller.signal.aborted)setProfile(next);
    }).catch(cause=>{if(ownerRef.current===owner&&!controller.signal.aborted)setLoadError(friendlyError(cause));})
      .finally(()=>{if(ownerRef.current===owner&&!controller.signal.aborted)setLoading(false);});
    return ()=>{controller.abort();controllerRef.current?.abort();};
  },[user?.id,reload]);

  /**
   * Portfolio: the photo picker, where every photo has a checkbox, so several are chosen at once (and more added with another pick).
   * Verification: one document from the file picker, since it may be a PDF.
   */
  const pick=async()=>{
    if(locked)return;
    setError('');
    try{
      let picked:PickedProviderFile[];
      if(portfolio){
        const chosen=await ImagePicker.launchImageLibraryAsync({
          mediaTypes:['images'],allowsMultipleSelection:true,selectionLimit:Math.max(1,MAX_PORTFOLIO_BATCH-files.length),
          orderedSelection:true,quality:1,exif:false,
        });
        if(chosen.canceled)return;
        picked=photoFiles(chosen.assets);
      }else{
        const chosen=await DocumentPicker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true,multiple:false});
        if(chosen.canceled)return;
        picked=chosen.assets.filter(asset=>asset?.uri&&asset.name).map(asset=>({uri:asset.uri,name:asset.name,size:asset.size,mimeType:asset.mimeType}));
      }
      if(!picked.length)throw new Error('The selected file could not be opened.');
      if(!portfolio){setFiles([picked[0]!]);return;}
      const merged=mergePicked(files,picked);
      setFiles(merged.files);
      if(merged.dropped)setError(`You can send up to ${MAX_PORTFOLIO_BATCH} photos at a time. ${merged.dropped} ${merged.dropped===1?'photo was':'photos were'} left out; send these first, then add the rest.`);
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to choose the file.');}
  };

  const removeFile=(index:number)=>{if(!locked)setFiles(previous=>previous.filter((_,i)=>i!==index));};

  /** Upload (unless stored already), wait for the security scan, then create the record that points at the file. */
  const runJob=async(job:Job,signal:AbortSignal,stopIfCancelled:()=>void)=>{
    let media=job.media,lastState=media?.state??'';
    try{
      if(!media){
        patchJob(job.key,{step:'uploading',error:undefined});
        media=await uploadProviderMedia(profile!.id,job.context,job.file,signal);
        lastState=media.state;
        patchJob(job.key,{media});
      }
      stopIfCancelled();
      patchJob(job.key,{step:'scanning',error:undefined});
      const ready=await waitUntilAvailable(media.id,{signal,onState:state=>{lastState=state;}});
      stopIfCancelled();
      patchJob(job.key,{step:'submitting'});
      if(job.context==='VERIFICATION_DOCUMENT')await submitVerificationDocument(profile!.id,ready.id,documentType!,description);
      else await publishPortfolioSubmission(profile!.id,ready.id,job.title,description);
      patchJob(job.key,{step:'done',error:undefined});
    }catch(cause){
      if(signal.aborted||cause instanceof Stopped){
        patchJob(job.key,{step:'failed',error:media?'Stopped. The file is stored; Try again carries on.':'Upload stopped.'});
        throw new Stopped();
      }
      if(cause instanceof ScanPendingError)patchJob(job.key,{step:'failed',error:cause.message});
      else if(fileProblem(lastState)&&lastState)patchJob(job.key,{step:'failed',media:undefined,error:fileProblem(lastState)!});
      else patchJob(job.key,{step:'failed',error:friendlyError(cause)});
    }
  };

  /** Sends every file that has not gone through yet, one after another. A failed file does not stop the others. */
  const send=async()=>{
    if(!profile||!user?.id||busyRef.current||outcome)return;
    if(!jobsRef.current.length){
      const problem=sendProblem({context:kind,documentType,title,file:files[0]??null});
      if(problem||!kind){setError(problem??'Choose what you are uploading.');return;}
      putJobs(files.map((file,index)=>({key:`${index}:${file.uri}`,file,context:kind,step:'waiting',
        title:kind==='VENDOR_PORTFOLIO'?portfolioItemTitle(title,index,files.length):''})));
    }
    const owner=user.id,controller=new AbortController();
    const stopIfCancelled=()=>{if(controller.signal.aborted)throw new Stopped();};
    controllerRef.current=controller;busyRef.current=true;setBusy(true);setError('');
    try{
      for(const job of jobsRef.current.filter(job=>job.step!=='done')){
        if(ownerRef.current!==owner)return;
        stopIfCancelled();
        await runJob(job,controller.signal,stopIfCancelled);
      }
    }catch(cause){
      if(!(cause instanceof Stopped))setError(friendlyError(cause));
    }finally{
      if(ownerRef.current===owner){busyRef.current=false;setBusy(false);}
      if(controllerRef.current===controller)controllerRef.current=null;
    }
    if(ownerRef.current!==owner)return;
    finish(controller.signal.aborted);
  };

  /** Shows the result once nothing is left to send, or how many still need another try. */
  const finish=(stopped:boolean)=>{
    const all=jobsRef.current,sent=all.filter(job=>job.step==='done').length;
    if(all.length&&sent===all.length){
      const verification=all[0]!.context==='VERIFICATION_DOCUMENT';
      setOutcome({message:verification
        ? `${documentTypeLabel(documentType)} sent. Keystone staff can now open this file for review. Your business is not verified until they approve it.`
        : sent===1?'Portfolio photo saved. It becomes public only after Keystone staff approve it.'
        : `${sent} portfolio photos saved. They become public only after Keystone staff approve them.`});
      return;
    }
    if(!stopped&&all.length>1)setError(`${sent} of ${all.length} sent. Tap Try again to resend the rest, or remove the ones that failed.`);
    else if(!stopped&&all.length===1)setError(all[0]!.error??'The file was not sent. Tap Try again.');
  };

  const removeJob=(key:string)=>{
    if(busyRef.current)return;
    putJobs(jobsRef.current.filter(job=>job.key!==key));
    setError('');
    if(!jobsRef.current.length){setFiles([]);return;}
    finish(true);
  };

  const confirmSend=()=>{
    if(started){void send();return;}
    const problem=sendProblem({context:kind,documentType,title,file:files[0]??null});
    if(problem){setError(problem);return;}
    const count=files.length;
    Alert.alert(
      kind==='VERIFICATION_DOCUMENT'?`Send ${documentTypeLabel(documentType).toLowerCase()} for review?`:count>1?`Submit ${count} portfolio photos?`:'Submit portfolio photo?',
      kind==='VERIFICATION_DOCUMENT'
        ? 'The file is stored privately. Only you and authorised Keystone staff can open it.'
        : count>1?'The photos stay hidden until Keystone staff approve them.':'The photo stays hidden until Keystone staff approve it.',
      [{text:'Cancel',style:'cancel'},{text:'Send',onPress:()=>void send()}],
    );
  };

  const cancel=()=>controllerRef.current?.abort();
  const startAnother=()=>{
    if(busyRef.current)return;
    putJobs([]);setOutcome(null);setFiles([]);setTitle('');setDescription('');setError('');
    setKind(intent.context);setDocumentType(intent.documentType);
  };

  if(loading)return <Loading variant="form" label="Loading your partner profile…"/>;
  const remaining=jobs.filter(job=>job.step!=='done').length;
  const current=jobs.find(job=>job.step==='uploading'||job.step==='scanning'||job.step==='submitting');
  const sendTitle=started?`Try again${jobs.length>1?` (${remaining})`:''}`
    : kind==='VERIFICATION_DOCUMENT'?'Upload and send for review'
    : portfolio?(files.length>1?`Upload and submit ${files.length} photos`:'Upload and submit photo'):'Upload';
  const heading=intent.replacing?`Replace ${documentTypeLabel(intent.documentType).toLowerCase()}`
    : intent.context==='VERIFICATION_DOCUMENT'?'Verification documents'
    : intent.context==='VENDOR_PORTFOLIO'?'Portfolio':'Portfolio & verification';
  const rows:{key:string;file:PickedProviderFile;job?:Job;index:number}[]=started
    ? jobs.map((job,index)=>({key:job.key,file:job.file,job,index}))
    : files.map((file,index)=>({key:`${index}:${file.uri}`,file,index}));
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
              title={value==='VENDOR_PORTFOLIO'?'Portfolio photos':'Verification document'} tone={kind===value?'primary':'outline'}
              disabled={locked} onPress={()=>{setKind(value);setFiles([]);setError('');}}/>)}
          </View>}
          {portfolio?<Field label="Portfolio title" value={title} onChangeText={setTitle} maxLength={140} editable={!locked}/>:null}
          {portfolio&&files.length>1&&!locked?<Text style={{color:colors.secondary}}>Each photo is saved with this title and a number, for example “{portfolioItemTitle(title.trim()||'Wedding stage',1,files.length)}”.</Text>:null}
          {kind==='VERIFICATION_DOCUMENT'?(intent.replacing
            ? <Text style={{color:colors.secondary,lineHeight:21}}>Document type: {documentTypeLabel(documentType)}. The new file is sent for review in place of the earlier one.</Text>
            : <>
              <Text style={{color:colors.text,fontWeight:'700'}}>Document type</Text>
              {VERIFICATION_DOCUMENT_TYPES.map(value=><Button key={value} title={documentTypeLabel(value)}
                tone={documentType===value?'primary':'outline'} disabled={locked} onPress={()=>{setDocumentType(value);setError('');}}/>)}
            </>):null}
          {kind?<Field label={portfolio?'Description (optional)':'Note for the reviewer (optional)'} value={description}
            onChangeText={setDescription} editable={!locked} multiline maxLength={500}/>:null}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>{portfolio?'2. Choose the photos':'2. Choose the file'}</Text>
          <Button onPress={()=>void pick()} tone="outline" disabled={locked||!kind||(portfolio&&files.length>=MAX_PORTFOLIO_BATCH)}
            title={portfolio?(files.length?'Add more photos':'Choose photos'):files.length?'Choose a different file':'Choose a file'}/>
          {rows.length?<View style={{gap:8}}>
            {rows.map(({key,file,job,index})=><View key={key} style={{flexDirection:'row',alignItems:'center',gap:10}}>
              <View style={{flex:1}}>
                <Text numberOfLines={1} style={{color:colors.text}}>{file.name}</Text>
                <Text style={{color:job?.step==='failed'?colors.danger:colors.secondary,fontSize:12}}>
                  {job?.error??`${file.size?Math.round(file.size/1024)+' KB':'Size unknown'}${job?` · ${stepLabel[job.step]}`:''}`}
                </Text>
                {job&&(job.step==='uploading'||job.step==='scanning'||job.step==='submitting')?<View style={{marginTop:6}}><ProgressBar label={`${file.name}: ${stepLabel[job.step]}`}/></View>:null}
              </View>
              {!locked||(job?.step==='failed'&&!busy)?<Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} hitSlop={10}
                onPress={()=>job?removeJob(job.key):removeFile(index)}>
                <Text style={{color:colors.danger,fontWeight:'800'}}>Remove</Text>
              </Pressable>:null}
            </View>)}
          </View>
            :<Text style={{color:colors.secondary}}>{kind==='VERIFICATION_DOCUMENT'?'A PDF or a clear photo of the document.'
              :portfolio?`Photos of your work. Select several at once (up to ${MAX_PORTFOLIO_BATCH}); you need at least 6 in your portfolio.`:'Choose what you are uploading first.'}</Text>}
        </Card>
        <Card>
          <Text style={{fontSize:17,fontWeight:'800',color:colors.text}}>3. Send to Keystone</Text>
          {outcome?<View style={{gap:9}}>
            <StatusBadge status="SUBMITTED"/>
            <Text style={{color:colors.text,lineHeight:21}}>{outcome.message}</Text>
            {intent.context?<Button title="Done" onPress={()=>router.back()}/>:null}
            <Button title={portfolio?'Add more photos':'Upload another file'} tone="outline" onPress={startAnother}/>
          </View>:<>
            {busy?<View accessibilityLiveRegion="polite" style={{gap:8}}>
              <Text style={{color:colors.text}}>
                {jobs.length>1?`Sending ${jobs.filter(job=>job.step==='done').length+1} of ${jobs.length}… `:''}{current?stepLabel[current.step]:'Working…'}
              </Text>
              <ProgressBar/>
            </View>:null}
            {started&&!busy?<Text style={{color:colors.secondary}}>Files already stored are not uploaded again.</Text>:null}
            <Button title={busy?'Working…':sendTitle} onPress={confirmSend} disabled={busy||(!started&&(!kind||!files.length))}/>
            {busy?<Button title="Cancel" tone="outline" onPress={cancel}/>:null}
            {started&&!busy?<Button title="Start over" tone="outline" onPress={startAnother}/>:null}
          </>}
        </Card>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
