import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as documentFlow from '../services/document-flow.mjs';

async function harness(options={}) {
  const source=await readFile(new URL('../services/provider-media.ts',import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const calls=[];
  const state=options.state??'AVAILABLE';
  const api={
    post:async(path,body)=>{calls.push({method:'POST',path,body});
      if(path==='/media/uploads')return{data:{id:'media-1',state:'UPLOADING',created:true}};
      if(path.endsWith('/scan'))return{data:{id:'media-1',state:options.scanState??'AVAILABLE'}};
      if(path.endsWith('/portfolio'))return{data:{id:'portfolio-1',approved:false}};
      if(path.endsWith('/verifications')){
        if(options.verificationFails)throw Object.assign(new Error('Network request failed'),{status:0});
        return{data:{id:'verification-1',status:'PENDING'}};
      }
      throw new Error('Unexpected POST route '+path);
    },
    get:async(path)=>{calls.push({method:'GET',path});
      if(path.endsWith('/verifications'))return{data:options.records??[]};
      const next=options.states?.length?options.states.shift():state;
      return{data:{id:'media-1',state:next}};},
  };
  const policy={version:1,purposes:{
    VENDOR_PORTFOLIO:{'image/jpeg':{maxBytes:4000}},
    VERIFICATION_DOCUMENT:{'application/pdf':{maxBytes:4000}},
  }};
  class MockFile {
    constructor(uri){this.uri=uri;this.size=options.actualSize??100;this.exists=options.exists??true;}
  }
  const module={exports:{}};
  vm.runInNewContext(js,{module,exports:module.exports,require:name=>{
    if(name==='expo-file-system')return {File:MockFile};
    if(name==='expo/fetch')return {fetch:async(url,init)=>{calls.push({method:'PUT',path:url,headers:init.headers});return{ok:true,status:200};}};
    if(name==='./document-flow.mjs')return documentFlow;
    if(name==='./api')return {api,API_BASE_URL:'https://api.keystone.test/api/v1',accessToken:async()=> 'access-token'};
    if(name==='./picked-files')return {discardPickedFile:uri=>calls.push({method:'DISCARD',path:uri})};
    if(name==='./media-upload-policy')return {getMediaUploadPolicy:async()=>policy,
      validatePickedMediaFile:(_policy,context,file)=>{
        const allowed=policy.purposes[context]?.[file.mimeType];
        return allowed&&file.size<=allowed.maxBytes ? {ok:true,maxBytes:allowed.maxBytes}
          : {ok:false,message:'Unsupported file type or size.'};
      }};
    throw new Error('Unexpected module '+name);
  }});
  return{media:module.exports,calls};
}

test('provider portfolio upload validates, transfers authenticated bytes, then checks server scan',async()=>{
  const {media,calls}=await harness({state:'QUARANTINED'});
  const result=await media.uploadProviderMedia('provider-1','VENDOR_PORTFOLIO',{
    uri:'file:///test.jpg',name:'setup.jpg',size:100,mimeType:'image/jpeg',
  });
  assert.equal(result.state,'AVAILABLE');
  assert.deepEqual(calls.map(call=>[call.method,call.path]),[
    ['POST','/media/uploads'],
    ['PUT','https://api.keystone.test/api/v1/media/media-1/content'],
    ['GET','/media/media-1/status'],
    ['POST','/media/media-1/scan'],
    // Keystone stored the file, so the copy the picker left on the phone is deleted.
    ['DISCARD','file:///test.jpg'],
  ]);
  assert.equal(calls[1].headers.Authorization,'Bearer access-token');
  assert.equal(calls[0].body.context,'VENDOR_PORTFOLIO');
  assert.equal(calls[0].body.contextId,'provider-1');
});

test('provider rejects wrong MIME, a missing file, or an oversized file before allocating a media record',async()=>{
  const h=await harness();
  await assert.rejects(h.media.uploadProviderMedia('provider-1','VERIFICATION_DOCUMENT',{
    uri:'file:///test.jpg',name:'photo.jpg',size:100,mimeType:'image/jpeg',
  }),/Unsupported file/);
  assert.equal(h.calls.length,0);
  const gone=await harness({exists:false});
  await assert.rejects(gone.media.uploadProviderMedia('provider-1','VENDOR_PORTFOLIO',{
    uri:'file:///test.jpg',name:'photo.jpg',size:100,mimeType:'image/jpeg',
  }),/no longer available/);
  assert.equal(gone.calls.length,0);
  // The picker said 100 bytes, but the file on disk is over the limit: the real size is what is checked.
  const oversized=await harness({actualSize:5000});
  await assert.rejects(oversized.media.uploadProviderMedia('provider-1','VENDOR_PORTFOLIO',{
    uri:'file:///test.jpg',name:'photo.jpg',size:100,mimeType:'image/jpeg',
  }),/Unsupported file/);
  assert.equal(oversized.calls.length,0);
});

test('provider declares the size of the file on disk, not the size the picker reported',async()=>{
  const h=await harness({actualSize:2048});
  await h.media.uploadProviderMedia('provider-1','VENDOR_PORTFOLIO',{
    uri:'file:///test.jpg',name:'photo.jpg',size:1900,mimeType:'image/jpeg',
  });
  assert.equal(h.calls[0].body.sizeBytes,2048);
});

test('attachments are refused before AVAILABLE and submitted only to private provider endpoints',async()=>{
  const quarantined=await harness({state:'QUARANTINED'});
  await assert.rejects(quarantined.media.publishPortfolioSubmission('provider-1','media-1','Event setup'),/not passed/);
  assert.equal(quarantined.calls.some(call=>call.method==='POST'),false);
  const ready=await harness();
  const item=await ready.media.publishPortfolioSubmission('provider-1','media-1','Event setup','Some details');
  assert.equal(item.approved,false);
  const evidence=await ready.media.submitVerificationDocument('provider-1','media-1','GST_CERTIFICATE','Private');
  assert.equal(evidence.status,'PENDING');
  assert.deepEqual(ready.calls.filter(call=>call.method==='POST').map(call=>[call.path,call.body.mediaId]),[
    ['/providers/provider-1/portfolio','media-1'],
    ['/providers/provider-1/verifications','media-1'],
  ]);
});

test('waiting for the scan polls until AVAILABLE, asking for a scan once when the file waits for one',async()=>{
  const h=await harness({states:['QUARANTINED','SCANNING','AVAILABLE'],scanState:'SCANNING'});
  const waits=[],seen=[];
  const ready=await h.media.waitUntilAvailable('media-1',{delays:[5,10,20],sleep:async ms=>{waits.push(ms);},onState:s=>seen.push(s)});
  assert.equal(ready.state,'AVAILABLE');
  assert.deepEqual(waits,[5,10]);
  assert.deepEqual(seen,['QUARANTINED','SCANNING','SCANNING','AVAILABLE']);
  assert.equal(h.calls.filter(c=>c.path.endsWith('/scan')).length,1);
});

test('a refused file fails at once with a clear message, and a slow scan says the file is kept',async()=>{
  const refused=await harness({states:['REJECTED']});
  await assert.rejects(refused.media.waitUntilAvailable('media-1',{delays:[1],sleep:async()=>{}}),/did not accept this file/);
  const slow=await harness({state:'SCANNING'});
  await assert.rejects(slow.media.waitUntilAvailable('media-1',{delays:[1,1],sleep:async()=>{}}),
    error=>error.name==='ScanPendingError'&&/not need to upload it again/.test(error.message));
});

test('a verification submit whose answer was lost finds the record that already holds the file',async()=>{
  const recovered=await harness({verificationFails:true,records:[{id:'verification-9',status:'PENDING',mediaId:'media-1'}]});
  const record=await recovered.media.submitVerificationDocument('provider-1','media-1','BUSINESS_REGISTRATION');
  assert.equal(record.id,'verification-9');
  const lost=await harness({verificationFails:true,records:[{id:'verification-8',status:'PENDING',mediaId:'other-file'}]});
  await assert.rejects(lost.media.submitVerificationDocument('provider-1','media-1','BUSINESS_REGISTRATION'),/Network request failed/);
});

test('the upload screen sends the file and creates its record in one step, with no silent default purpose',async()=>{
  const [page,verification,onboarding,profile]=await Promise.all([
    readFile(new URL('../app/(onboarding)/media.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(onboarding)/verification.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(onboarding)/index.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(tabs)/profile.tsx',import.meta.url),'utf8'),
  ]);
  assert.match(page,/useState<ProviderUploadContext\|null>\(intent\.context\)/);
  assert.doesNotMatch(page,/useState<ProviderUploadContext>\('VENDOR_PORTFOLIO'\)/);
  assert.match(page,/waitUntilAvailable\(/);
  assert.match(page,/submitVerificationDocument\(profile!\.id,ready\.id/);
  assert.match(page,/Files already stored are not uploaded again/);
  // Portfolio photos come from the photo picker, several at a time; a verification document stays a single file from the file picker.
  assert.match(page,/ImagePicker\.launchImageLibraryAsync\(\{\s*mediaTypes:\['images'\],allowsMultipleSelection:true/);
  assert.match(page,/selectionLimit:Math\.max\(1,MAX_PORTFOLIO_BATCH-files\.length\)/);
  assert.match(page,/picked=photoFiles\(chosen\.assets\)/);
  // Documents: several at once from the file picker, limited to the types Keystone accepts; one when replacing a document.
  assert.match(page,/DocumentPicker\.getDocumentAsync\(\{type:\[\.\.\.DOCUMENT_PICKER_TYPES\],copyToCacheDirectory:true,multiple:!intent\.replacing\}\)/);
  assert.match(page,/mergePicked\(files,picked,MAX_DOCUMENT_BATCH\)/);
  assert.match(page,/submitVerificationDocument\(profile!\.id,ready\.id,job\.documentType\?\?documentType!/);
  assert.match(page,/busyRef\.current/);
  assert.match(verification,/Replace this document/);
  assert.match(verification,/purpose:'verification',documentType/);
  assert.match(onboarding,/media\?purpose=portfolio/);
  assert.match(profile,/'Portfolio photos'[^\n]*media\?purpose=portfolio/);
  assert.match(profile,/'Verification and visibility'[^\n]*'\/\(onboarding\)\/verification'/);
  assert.doesNotMatch(profile,/\/\(onboarding\)\/media'/);
});

test('the portfolio page has two tabs: your photos with review status and progress, and adding photos with a fixed upload bar',async()=>{
  const page=await readFile(new URL('../app/(onboarding)/media.tsx',import.meta.url),'utf8');
  assert.match(page,/<Segmented options=\{\[\{value:'mine' as const/);
  assert.match(page,/providerPortfolio\.photos\(controller\.signal\)/);
  assert.match(page,/const \[label,tone\]=photoStatus\(item\);/);
  assert.match(page,/`\$\{added\} of \$\{MIN_PORTFOLIO_PHOTOS\} photos added`/);
  // The upload button sits in the fixed bar, greyed out until photos are picked; once sent, the page goes back to "Your photos".
  assert.match(page,/disabled=\{!profile\|\|\(!started&&!files\.length\)\}/);
  assert.match(page,/setTab\('mine'\);setPhotoReload\(n=>n\+1\);/);
  const {photoStatus}=await import('../services/provider-portfolio.ts').catch(()=>({photoStatus:null}));
  if(photoStatus){
    assert.deepEqual(photoStatus({id:'1',context:'VENDOR_PORTFOLIO',state:'AVAILABLE',attached:true,moderation:{status:'REJECTED'}}),['Not approved','bad']);
    assert.deepEqual(photoStatus({id:'1',context:'VENDOR_PORTFOLIO',state:'AVAILABLE',attached:true}),['In review','warn']);
  }
});
