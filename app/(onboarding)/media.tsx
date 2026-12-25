import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { Banner, Button as UiButton, Cell, Field as UiField, Group, Icon, ProgressBar, Screen, Segmented, Skeleton, StateView, Tag, shadow, type, useTokens, LoadError, type Tone } from '@/ui';
import { providerPortfolio, photoStatus, type OwnMediaItem } from '@/services/provider-portfolio';
import { MIN_PORTFOLIO_PHOTOS, portfolioProgress } from '@/services/setup-progress';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { businessDetailsComplete, needsBusinessDocument } from '@/services/business-details.mjs';
import { isOfflineError } from '@/services/network';
import {
  ScanPendingError, publishPortfolioSubmission, submitVerificationDocument, uploadProviderMedia, waitUntilAvailable,
  type PickedProviderFile, type ProviderMediaRecord, type ProviderUploadContext,
} from '@/services/provider-media';
import {
  DOCUMENT_PICKER_TYPES, MAX_DOCUMENT_BATCH, MAX_PORTFOLIO_BATCH, VERIFICATION_DOCUMENT_TYPES, documentTypeLabel, documentsProblem, fileProblem, mergePicked,
  photoFiles, pickedKey, portfolioItemTitle, sendProblem, uploadIntent,
} from '@/services/document-flow.mjs';

type Step='waiting'|'uploading'|'scanning'|'submitting'|'done'|'failed';
/** One chosen file on its way to Keystone. `media` is kept once stored, so Try again resumes from the step that failed instead of uploading again. */
type Job={key:string;file:PickedProviderFile;title:string;context:ProviderUploadContext;step:Step;media?:ProviderMediaRecord;error?:string;
  /** Verification only: what this file is (each document in a batch has its own type). */
  documentType?:string};
type Outcome={message:string};

const stepLabel:Record<Step,string>={
  waiting:'Waiting', uploading:'Uploading…', scanning:'Checking…', submitting:'Sending…', done:'Sent', failed:'Not sent',
};
/** What counts as each document, said on its card so the partner knows which file to choose. */
const DOC_HINT:Record<string,string>={
  BUSINESS_REGISTRATION:'Udyam, shop licence or company certificate',
  GST_CERTIFICATE:'Your GST certificate',
  OTHER:'Any other business proof',
};
const DOC_ICON:Record<string,'briefcase'|'receipt'|'doc'>={BUSINESS_REGISTRATION:'briefcase',GST_CERTIFICATE:'receipt',OTHER:'doc'};
const stepTone:Record<Step,Tone|'neutral'>={
  waiting:'neutral', uploading:'brand', scanning:'brand', submitting:'brand', done:'ok', failed:'bad',
};

class Stopped extends Error {}

export default function ProviderMediaSetup(){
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
  /** Verification: the document type chosen for each picked file, by pickedKey(file). */
  const [docTypes,setDocTypes]=useState<Record<string,string>>({});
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

  // Portfolio view: "Your photos" (what is in the portfolio, with each photo's review status) and "Add photos" (the upload).
  const t=useTokens();
  const [tab,setTab]=useState<'mine'|'add'>('mine');
  const [photos,setPhotos]=useState<OwnMediaItem[]|null>();
  const [links,setLinks]=useState<Record<string,string|null>>({});
  const [photoReload,setPhotoReload]=useState(0);
  const [sentNotice,setSentNotice]=useState('');
  useEffect(()=>{
    if(intent.context!=='VENDOR_PORTFOLIO')return undefined;
    const controller=new AbortController(),owner=user?.id;
    providerPortfolio.photos(controller.signal).then(async items=>{
      if(controller.signal.aborted||ownerRef.current!==owner)return;
      const mine=items.filter(item=>item.attached);
      setPhotos(mine);
      if(!mine.length)setTab(current=>current==='mine'&&photoReload===0?'add':current);
      // Thumbnails: a short-lived link per photo, a few at a time.
      for(let i=0;i<Math.min(mine.length,30);i+=6){
        const batch=mine.slice(i,i+6);
        const found=await Promise.all(batch.map(item=>providerPortfolio.photoLink(item.id,controller.signal)));
        if(controller.signal.aborted||ownerRef.current!==owner)return;
        setLinks(previous=>({...previous,...Object.fromEntries(batch.map((item,index)=>[item.id,found[index]]))}));
      }
    }).catch(()=>{if(!controller.signal.aborted)setPhotos(null);});
    return ()=>controller.abort();
  },[intent.context,user?.id,photoReload]);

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
   * Verification: several documents from the file picker (PDF or photo), each given its own type; one when replacing a document.
   * Documents are picked for a type the partner chose first (`presetType`), and every picked file is given that type.
   */
  const pick=async(presetType?:string)=>{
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
        const chosen=await DocumentPicker.getDocumentAsync({type:[...DOCUMENT_PICKER_TYPES],copyToCacheDirectory:true,multiple:!intent.replacing});
        if(chosen.canceled)return;
        picked=chosen.assets.filter(asset=>asset?.uri&&asset.name).map(asset=>({uri:asset.uri,name:asset.name,size:asset.size,mimeType:asset.mimeType}));
      }
      if(!picked.length)throw new Error('The selected file could not be opened.');
      if(!portfolio){
        // Replacing one document: a single file, already known to be that type.
        if(intent.replacing){const file=picked[0]!;setFiles([file]);setDocTypes({[pickedKey(file)]:intent.documentType!});return;}
        const merged=mergePicked(files,picked,MAX_DOCUMENT_BATCH);
        setFiles(merged.files);
        if(presetType)setDocTypes(previous=>({...previous,...Object.fromEntries(picked.map(file=>[pickedKey(file),presetType]))}));
        if(merged.dropped)setError(`Up to ${MAX_DOCUMENT_BATCH} files at a time. Send these first, then add the rest.`);
        return;
      }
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
      if(job.context==='VERIFICATION_DOCUMENT')await submitVerificationDocument(profile!.id,ready.id,job.documentType??documentType!,description);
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
      const problem=kind==='VERIFICATION_DOCUMENT'?documentsProblem(files,docTypes):sendProblem({context:kind,documentType,title,file:files[0]??null});
      if(problem||!kind){setError(problem??'Choose what you are uploading.');return;}
      putJobs(files.map((file,index)=>({key:`${index}:${file.uri}`,file,context:kind,step:'waiting',
        title:kind==='VENDOR_PORTFOLIO'?portfolioItemTitle(title,index,files.length):'',
        documentType:kind==='VERIFICATION_DOCUMENT'?docTypes[pickedKey(file)]:undefined})));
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
        ? `We'll check ${sent===1?'it':'them'} and let you know.`
        : sent===1?'Portfolio photo saved. It becomes public only after Keystone staff approve it.'
        : `${sent} portfolio photos saved. They become public only after Keystone staff approve them.`});
      if(!verification){
        setSentNotice(sent===1?'1 photo sent for review':`${sent} photos sent for review`);
        putJobs([]);setOutcome(null);setFiles([]);setTitle('');setDescription('');
        setTab('mine');setPhotoReload(n=>n+1);
      }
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
    const problem=kind==='VERIFICATION_DOCUMENT'?documentsProblem(files,docTypes):sendProblem({context:kind,documentType,title,file:files[0]??null});
    if(problem){setError(problem);return;}
    const count=files.length;
    Alert.alert(
      kind==='VERIFICATION_DOCUMENT'?(count>1?`Send ${count} documents for review?`:`Send ${documentTypeLabel(docTypes[pickedKey(files[0])]).toLowerCase()} for review?`)
        :count>1?`Submit ${count} portfolio photos?`:'Submit portfolio photo?',
      kind==='VERIFICATION_DOCUMENT'
        ? 'Only you and Keystone staff can see '+(count>1?'them.':'it.')
        : count>1?'The photos stay hidden until Keystone staff approve them.':'The photo stays hidden until Keystone staff approve it.',
      [{text:'Cancel',style:'cancel'},{text:'Send',onPress:()=>void send()}],
    );
  };

  const cancel=()=>controllerRef.current?.abort();
  const startAnother=()=>{
    if(busyRef.current)return;
    putJobs([]);setOutcome(null);setFiles([]);setDocTypes({});setTitle('');setDescription('');setError('');
    setKind(intent.context);setDocumentType(intent.documentType);
  };

  if(loading)return <Loading variant="form" label="Loading your partner profile…"/>;
  const remaining=jobs.filter(job=>job.step!=='done').length;
  const current=jobs.find(job=>job.step==='uploading'||job.step==='scanning'||job.step==='submitting');
  const sendTitle=started?`Try again${jobs.length>1?` (${remaining})`:''}`
    : kind==='VERIFICATION_DOCUMENT'?(files.length>1?`Send ${files.length} documents for review`:'Send for review')
    : portfolio?(files.length>1?`Upload ${files.length} photos`:files.length===1?'Upload 1 photo':'Upload photos'):'Upload';
  const rows:{key:string;file:PickedProviderFile;job?:Job;index:number}[]=started
    ? jobs.map((job,index)=>({key:job.key,file:job.file,job,index}))
    : files.map((file,index)=>({key:`${index}:${file.uri}`,file,index}));
  if(intent.context==='VENDOR_PORTFOLIO'){
    const progress=portfolioProgress(photos);
    const added=progress?.added??0;
    const canPickMore=!locked&&files.length<MAX_PORTFOLIO_BATCH;
    const footer=tab==='mine'
      ? <UiButton label="Add photos" icon="plus" onPress={()=>{setSentNotice('');setTab('add');}}/>
      : busy
        ? <View style={styles.actions}>
            <UiButton label="Cancel" variant="secondary" block style={{flex:1}} onPress={cancel}/>
            <UiButton label={jobs.length>1?`Sending ${jobs.filter(job=>job.step==='done').length+1} of ${jobs.length}…`:'Sending…'} busy block style={{flex:1.6}}/>
          </View>
        : <UiButton label={sendTitle} icon={started?'refresh':'upload'} disabled={!profile||(!started&&!files.length)} onPress={confirmSend}/>;
    return <Screen header={{kind:'back',backLabel:'Back',onBack:()=>{if(!busy)router.back();},title:'Portfolio photos'}} footer={footer}>
      <Segmented options={[{value:'mine' as const,label:photos?`Your photos · ${added}`:'Your photos'},{value:'add' as const,label:files.length?`Add photos · ${files.length}`:'Add photos'}]}
        value={tab} onChange={next=>{if(!busy)setTab(next);}}/>
      <View style={{height:16}}/>
      {!profile&&isOfflineError(loadError)?<LoadError title="Your profile didn’t load" error={loadError} onRetry={()=>setReload(v=>v+1)}/>
        :!profile?<Banner tone="bad" icon="alert" title="Your profile didn’t load" action={<UiButton label="Try again" size="sm" variant="secondary" onPress={()=>setReload(v=>v+1)}/>}>{loadError||'Try again in a moment.'}</Banner>:null}

      {tab==='mine'?<>
        {sentNotice?<View style={{marginBottom:12}}><Banner tone="ok" icon="check" title={sentNotice}>They show to customers once Keystone staff approve them.</Banner></View>:null}
        {/* How far along: the minimum to finish this setup step, and how many photos are waiting for review. */}
        <View style={[styles.progressCard,{backgroundColor:t.surface,borderColor:t.edge}]}>
          <View style={styles.progressTop}>
            <Text style={[type.bodyStrong,{color:t.ink}]}>{progress?.done?`${added} photos in your portfolio`:`${added} of ${MIN_PORTFOLIO_PHOTOS} photos added`}</Text>
            {progress?.done?<Tag label="Done" tone="ok" icon="check"/>:null}
          </View>
          <View style={[styles.bar,{backgroundColor:t.subtle}]}><View style={{width:`${Math.min(100,added/MIN_PORTFOLIO_PHOTOS*100)}%`,height:'100%',borderRadius:3,backgroundColor:t.link}}/></View>
          <Text style={[type.sub,{color:t.secondary}]}>
            {progress?.done?'Keep adding your best work any time.':`Add at least ${MIN_PORTFOLIO_PHOTOS} photos of your work.`}
            {progress?.waiting?` ${progress.waiting} waiting for review.`:''}
            {progress?.rejected?` ${progress.rejected} not approved: add ${progress.rejected===1?'another photo':'other photos'} in ${progress.rejected===1?'its':'their'} place.`:''}
          </Text>
        </View>
        {photos===undefined?(
          <View style={styles.grid}>{Array.from({length:6},(_,i)=><Skeleton key={i} width="31.5%" height={110} radius={14}/>)}</View>
        ):photos===null?(
          <Banner tone="warn" icon="alert" title="Your photos didn’t load" action={<UiButton label="Try again" size="sm" variant="secondary" onPress={()=>setPhotoReload(n=>n+1)}/>}>Check your connection and try again.</Banner>
        ):photos.length?(
          <View style={styles.grid}>
            {photos.map(item=>{
              const [label,tone]=photoStatus(item);
              const uri=links[item.id];
              return <View key={item.id} style={[styles.tile,{backgroundColor:t.subtle}]} accessible accessibilityLabel={`Portfolio photo, ${label}`}>
                {uri?<Image source={{uri}} style={StyleSheet.absoluteFill} resizeMode="cover"/>:<Icon name="image" size={26} color={t.tertiary}/>}
                <View style={styles.badge}><Tag label={label} tone={tone}/></View>
              </View>;
            })}
          </View>
        ):(
          <StateView icon="image" title="No photos yet" body={`Show customers your best work: add at least ${MIN_PORTFOLIO_PHOTOS} photos of events you’ve done.`}/>
        )}
      </>:<>
        {error?<View style={{marginBottom:12}}><Banner tone="bad" icon="alert">{error}</Banner></View>:null}
        {/* Picked photos as thumbnails, each with ✕ and, once sending, its own progress; the big tile adds more. */}
        <View style={styles.grid}>
          {rows.map(({key,file,job,index})=>{
            const sending=job&&(job.step==='uploading'||job.step==='scanning'||job.step==='submitting');
            return <View key={key} style={[styles.tile,{backgroundColor:t.subtle}]}>
              <Image source={{uri:file.uri}} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={file.name}/>
              {job?<View style={[styles.veil,{backgroundColor:job.step==='done'?'rgba(16,80,60,0.45)':job.step==='failed'?'rgba(120,20,30,0.5)':'rgba(0,0,0,0.35)'}]}>
                <Icon name={job.step==='done'?'check':job.step==='failed'?'alert':'upload'} size={20} color="#FFFFFF"/>
                <Text style={styles.veilText}>{stepLabel[job.step]}</Text>
              </View>:null}
              {!locked||(job?.step==='failed'&&!busy)?<Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} hitSlop={8}
                onPress={()=>job?removeJob(job.key):removeFile(index)} style={styles.remove}>
                <Icon name="x" size={13} color="#FFFFFF" strokeWidth={2.6}/>
              </Pressable>:null}
              {sending?<View style={styles.tileBar}><ProgressBar label={`${file.name}: ${stepLabel[job!.step]}`}/></View>:null}
            </View>;
          })}
          {canPickMore?<Pressable accessibilityRole="button" accessibilityLabel={files.length?'Add more photos':'Choose photos'} onPress={()=>void pick()}
            style={({pressed})=>[files.length?styles.tile:styles.pickBig,styles.pick,{borderColor:t.controlEdge,backgroundColor:pressed?t.press:t.surface}]}>
            <View style={[styles.pickIcon,{backgroundColor:t.tint}]}><Icon name={files.length?'plus':'camera'} size={22} color={t.link}/></View>
            <Text style={[type.sub,{color:t.ink,fontWeight:'600',textAlign:'center'}]}>{files.length?'Add more':'Choose photos'}</Text>
            {files.length?null:<Text style={[type.foot,{color:t.secondary,textAlign:'center'}]}>Up to {MAX_PORTFOLIO_BATCH} at a time, from your gallery</Text>}
          </Pressable>:null}
        </View>
        {files.length||started?<>
          <UiField label="What do these photos show?" value={title} onChangeText={setTitle} maxLength={140} editable={!locked} placeholder="For example, Wedding stage decor"/>
          {files.length>1&&!locked?<Text style={[type.foot,{color:t.secondary,marginTop:6}]}>Each photo is saved as “{portfolioItemTitle(title.trim()||'Wedding stage decor',1,files.length)}”, “…2” and so on.</Text>:null}
          <UiField label="Description" optional value={description} onChangeText={setDescription} editable={!locked} multiline lines={2} maxLength={500}
            placeholder="The event, the theme, what you did"/>
        </>:null}
        {started&&!busy?<Text style={[type.foot,{color:t.secondary,marginTop:12}]}>Files already stored are not uploaded again.</Text>:null}
        <Text style={[type.foot,{color:t.secondary,marginTop:14}]}>Photos stay hidden until Keystone staff approve them. Use clear photos of your own work.</Text>
      </>}
    </Screen>;
  }

  // Opened without a purpose (an old link): ask which, rather than guessing.
  if(!intent.context)return <Screen header={{kind:'back',backLabel:'Back',title:'What are you uploading?'}}>
    <Group>
      <Cell icon="image" title="Portfolio photos" sub="Photos of your work for customers" onPress={()=>router.replace('/(onboarding)/media?purpose=portfolio' as never)}/>
      <Cell icon="shield" title="Verification documents" sub="Business registration, GST certificate" onPress={()=>router.replace('/(onboarding)/media?purpose=verification' as never)}/>
    </Group>
  </Screen>;

  // Verification documents: one card per document type (only the one being replaced, when replacing).
  const canPickMore=!locked&&(intent.replacing?files.length===0:files.length<MAX_DOCUMENT_BATCH);
  const docTypeList=(intent.replacing?[intent.documentType!]:[...VERIFICATION_DOCUMENT_TYPES])
    .filter(value=>!locked||rows.some(({file,job})=>(job?.documentType??docTypes[pickedKey(file)])===value));
  const footer=outcome
    ? <View style={styles.actions}>
        <UiButton label="Upload more" variant="secondary" block style={{flex:1}} onPress={startAnother}/>
        <UiButton label="Done" block style={{flex:1}} onPress={()=>router.back()}/>
      </View>
    : busy
      ? <View style={styles.actions}>
          <UiButton label="Cancel" variant="secondary" block style={{flex:1}} onPress={cancel}/>
          <UiButton label={jobs.length>1?`Sending ${jobs.filter(job=>job.step==='done').length+1} of ${jobs.length}…`:'Sending…'} busy block style={{flex:1.6}}/>
        </View>
      : <UiButton label={sendTitle} icon={started?'refresh':'upload'} disabled={!profile||(!started&&!files.length)} onPress={confirmSend}/>;
  return <Screen footer={footer}
    header={{kind:'back',backLabel:'Back',onBack:()=>{if(!busy)router.back();},
      title:intent.replacing?`Replace ${documentTypeLabel(intent.documentType).toLowerCase()}`:'Upload documents',
      sub:intent.replacing?'This replaces your old file.':'Only you and Keystone staff can see these.'}}>
    {!profile&&isOfflineError(loadError)?<LoadError title="Your profile didn’t load" error={loadError} onRetry={()=>setReload(v=>v+1)}/>
    :!profile?<Banner tone="bad" icon="alert" title="Your profile didn’t load" action={<UiButton label="Try again" size="sm" variant="secondary" onPress={()=>setReload(v=>v+1)}/>}>{loadError||'Try again in a moment.'}</Banner>
    :!businessDetailsComplete(profile)?<StateView icon="edit" title="Business details first" body="Add what you do and your years of experience, then upload your documents."
      actionLabel="Open business details" onAction={()=>router.replace('/(onboarding)/business' as never)}/>
    :outcome?<StateView icon="check" tone="ok" title={jobs.length>1?`${jobs.length} documents sent`:'Document sent'} body={outcome.message}/>
    :<>
      {error?<View style={{marginBottom:12}}><Banner tone="bad" icon="alert">{error}</Banner></View>:null}
      {!locked&&!intent.replacing?<Text style={[type.sub,{color:t.secondary,marginBottom:14}]}>{needsBusinessDocument(profile.yearsInBusiness)
        ?`You have ${profile.yearsInBusiness} years of experience, so your business registration or GST certificate is required.`:'Add a PDF or photo for each document.'}</Text>:null}
      {/* One card per document type. It says what counts as that document and holds the files added for it, so the partner sees
          at a glance which documents are in and adds a file where it belongs. Once sending, only the cards with files stay. */}
      <View style={{gap:14}}>
        {docTypeList.map(value=>{
          const own=rows.filter(({file,job})=>(job?.documentType??docTypes[pickedKey(file)])===value);
          const added=own.length>0;
          const allSent=added&&own.every(({job})=>job?.step==='done');
          return <View key={value} style={[styles.typeCard,{backgroundColor:t.surface,borderColor:added?t.link:t.edge,boxShadow:shadow(t.elevCard)}]}>
            <View style={styles.typeHead}>
              <View style={[styles.typeIcon,{backgroundColor:allSent?t.successBg:t.tint}]}>
                <Icon name={allSent?'check':DOC_ICON[value]??'doc'} size={24} color={allSent?t.success:t.link}/>
              </View>
              <View style={{flex:1,minWidth:0}}>
                <Text accessibilityRole="header" style={[type.headline,{color:t.ink}]}>{documentTypeLabel(value)}</Text>
                <Text style={[type.foot,{color:t.secondary,marginTop:3}]}>{DOC_HINT[value]??'A PDF or photo'}</Text>
              </View>
              {added&&!started?<Tag label={own.length===1?'Added':`${own.length} added`} tone="ok" icon="check"/>:null}
            </View>
            {own.map(({key,file,job,index})=>{
              const sending=job&&(job.step==='uploading'||job.step==='scanning'||job.step==='submitting');
              const [bg,fg]=job?.step==='done'?[t.successBg,t.success]:job?.step==='failed'?[t.dangerBg,t.danger]:[t.surface,t.link];
              const size=file.size?(file.size>=1024*1024?`${(file.size/(1024*1024)).toFixed(1)} MB`:`${Math.max(1,Math.round(file.size/1024))} KB`):null;
              const sub=job?.error??[size,file.mimeType==='application/pdf'?'PDF':file.mimeType?'Photo':null].filter(Boolean).join(' · ');
              return <View key={key} style={[styles.fileRow,{backgroundColor:t.subtle}]}>
                <View style={styles.docTop}>
                  <View style={[styles.docIcon,{backgroundColor:bg}]}><Icon name={job?.step==='done'?'check':job?.step==='failed'?'alert':'doc'} size={20} color={fg}/></View>
                  <View style={{flex:1,minWidth:0}}>
                    <Text numberOfLines={1} style={[type.bodyStrong,{color:t.ink}]}>{file.name}</Text>
                    {sub?<Text style={[type.foot,{color:job?.step==='failed'?t.danger:t.secondary,marginTop:2}]}>{sub}</Text>:null}
                  </View>
                  {job?<Tag label={stepLabel[job.step]} tone={stepTone[job.step]}/>:null}
                  {!locked||(job?.step==='failed'&&!busy)?<Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} hitSlop={10}
                    onPress={()=>job?removeJob(job.key):removeFile(index)} style={({pressed})=>[styles.docRemove,{backgroundColor:pressed?t.press:t.surface}]}>
                    <Icon name="x" size={15} color={t.secondary} strokeWidth={2.4}/>
                  </Pressable>:null}
                </View>
                {sending?<View style={{marginTop:12}}><ProgressBar label={`${file.name}: ${stepLabel[job!.step]}`}/></View>:null}
              </View>;
            })}
            {canPickMore?<Pressable accessibilityRole="button" accessibilityLabel={added?`Add another ${documentTypeLabel(value).toLowerCase()} file`:`Choose the ${documentTypeLabel(value).toLowerCase()} file`}
              onPress={()=>void pick(intent.replacing?undefined:value)}
              style={({pressed})=>[styles.typePick,{borderColor:added?t.controlEdge:t.link,backgroundColor:pressed?t.press:added?t.surface:t.tint}]}>
              <Icon name={added?'plus':'upload'} size={20} color={t.link}/>
              <Text style={[type.bodyStrong,{color:t.link}]}>{added?'Add another file':'Choose file'}</Text>
            </Pressable>:null}
          </View>;
        })}
      </View>
      {files.length||started?<UiField label="Note for the reviewer" optional value={description} onChangeText={setDescription} editable={!locked} multiline lines={2} maxLength={500}
        placeholder="Anything we should know"/>:null}
      {started&&!busy?<Text style={[type.foot,{color:t.secondary,marginTop:12}]}>Files already stored are not uploaded again.</Text>:null}
      <Text style={[type.foot,{color:t.secondary,marginTop:14}]}>We check each document before you’re verified.</Text>
    </>}
  </Screen>;
}

const styles=StyleSheet.create({
  actions:{flexDirection:'row',gap:10},
  progressCard:{borderWidth:1,borderRadius:16,padding:14,gap:10,marginBottom:16},
  progressTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  bar:{height:6,borderRadius:3,overflow:'hidden'},
  grid:{flexDirection:'row',flexWrap:'wrap',gap:8},
  tile:{width:'31.5%',aspectRatio:1,borderRadius:14,overflow:'hidden',alignItems:'center',justifyContent:'center'},
  badge:{position:'absolute',left:6,bottom:6,right:6,flexDirection:'row'},
  veil:{position:'absolute',top:0,left:0,right:0,bottom:0,alignItems:'center',justifyContent:'center',gap:4},
  veilText:{color:'#FFFFFF',fontSize:12,fontWeight:'700'},
  remove:{position:'absolute',top:6,right:6,width:24,height:24,borderRadius:12,backgroundColor:'rgba(0,0,0,0.55)',alignItems:'center',justifyContent:'center'},
  tileBar:{position:'absolute',left:6,right:6,bottom:6},
  pick:{borderWidth:1.5,borderStyle:'dashed',alignItems:'center',justifyContent:'center',gap:6,padding:10},
  pickBig:{width:'100%',minHeight:170,borderRadius:18},
  pickIcon:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
  typeCard:{borderWidth:1,borderRadius:20,padding:16,gap:12},
  typeHead:{flexDirection:'row',alignItems:'flex-start',gap:14},
  typeIcon:{width:48,height:48,borderRadius:14,alignItems:'center',justifyContent:'center'},
  fileRow:{borderRadius:14,padding:12},
  typePick:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,minHeight:52,borderRadius:14,borderWidth:1.5,borderStyle:'dashed'},
  docTop:{flexDirection:'row',alignItems:'center',gap:12},
  docIcon:{width:40,height:40,borderRadius:12,alignItems:'center',justifyContent:'center'},
  docRemove:{width:32,height:32,borderRadius:16,alignItems:'center',justifyContent:'center'},
});
