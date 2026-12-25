import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { api, API_BASE_URL, accessToken } from './api';
import { getMediaUploadPolicy, validatePickedMediaFile } from './media-upload-policy';
import { discardPickedFile } from './picked-files';
import { SCAN_WAIT_DELAYS_MS, fileProblem, findSubmission, scanStep } from './document-flow.mjs';

export type ProviderUploadContext = 'VENDOR_PORTFOLIO' | 'VERIFICATION_DOCUMENT';
/** Every kind of file the partner app uploads: its business files, and a quote's PDF (whose context is the quote). */
export type MediaUploadContext = ProviderUploadContext | 'QUOTATION_DOCUMENT';
export type PickedProviderFile = {uri:string;name:string;size?:number|null;mimeType?:string|null};
export type ProviderMediaRecord = {
  id:string;context:string;state:string;attached:boolean;public:boolean;
  moderation?:{status:string};displayName?:string;
};
type MediaStart = ProviderMediaRecord & {created:boolean};
const storedStates=new Set(['AVAILABLE','QUARANTINED','SCANNING']);

export async function uploadProviderMedia(
  contextId:string, context:MediaUploadContext,file:PickedProviderFile,signal?:AbortSignal,
):Promise<ProviderMediaRecord>{
  if(!file.uri || !file.name.trim() || file.name.length>255)throw new Error('Choose a file with a valid name.');
  if(signal?.aborted)throw new Error('Upload cancelled.');
  // The size a picker reports comes from Android's content provider and is often wrong (cloud photos, HEIC converted to JPEG, some
  // PDFs). What gets sent is the app's own cached copy, so its size on disk is the one that counts; Keystone checks the bytes it
  // receives against it.
  const nativeFile=new File(file.uri);
  if(!nativeFile.exists)throw new Error('The chosen file is no longer available. Please select it again.');
  const size=nativeFile.size;
  if(!Number.isSafeInteger(size) || size<12)throw new Error('This file is empty or too small.');
  const policy=await getMediaUploadPolicy();
  const permitted=validatePickedMediaFile(policy,context,{...file,size});
  if(!permitted.ok)throw new Error(permitted.message);
  const {data:initiated}=await api.post<MediaStart>('/media/uploads',{
    context,contextId,fileName:file.name.trim(),
    contentType:file.mimeType!.toLowerCase(),sizeBytes:size,
  },{signal});
  if(!initiated?.id || initiated.state!=='UPLOADING')throw new Error('Keystone could not initialize this upload.');
  if(signal?.aborted)throw new Error('Upload cancelled.');
  // Stream file bytes directly to the authenticated Keystone endpoint.
  // Keystone checks actual size, MIME content and security before allowing attachment.
  const token=await accessToken();
  if(!token)throw new Error('Your session expired. Sign in again before uploading.');
  const response=await expoFetch(`${API_BASE_URL}/media/${encodeURIComponent(initiated.id)}/content`,{
    method:'PUT',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/octet-stream'},
    body:nativeFile,signal,
  });
  if(!response.ok)throw new Error(receiveProblem(response.status,context==='VENDOR_PORTFOLIO'?'photo':context==='QUOTATION_DOCUMENT'?'PDF':'document'));
  const {data:received}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(initiated.id)}/status`,{signal});
  if(!received?.id || received.id!==initiated.id || !storedStates.has(received.state))
    throw new Error('Keystone has not confirmed the file was stored. Check its status before retrying.');
  if(received.state==='QUARANTINED'){
    // A scan is permitted for the owner. Failure means keep it in review; never attach.
    try{
      const {data:scanned}=await api.post<ProviderMediaRecord>(`/media/${encodeURIComponent(received.id)}/scan`,{},{signal});
      if(scanned?.id===received.id){discardPickedFile(file.uri);return scanned;}
    }catch{
      // Background/manual scanner availability varies; the UI reports actual state.
    }
  }
  // Keystone holds the file now, and Try again resumes from the stored copy: the one on the phone is no longer needed.
  discardPickedFile(file.uri);
  return received;
}

/**
 * What to tell the partner when Keystone did not take the file's bytes. Only a refusal about the file itself asks them to change the
 * file; a storage outage on Keystone's side says so, so nobody re-picks or edits a photo that was fine.
 */
export function receiveProblem(status:number,kind:'photo'|'PDF'|'document'='photo'){
  const noun=kind==='photo'?'photo':kind==='PDF'?'PDF':'document';
  if(status===413)return `This ${noun} is too large. Choose a smaller one.`;
  if(status===415||status===422)return kind==='PDF'?'Keystone could not read this file. Choose a PDF.':kind==='photo'?'Keystone could not read this file. Choose a JPEG, PNG or WebP photo.':'Keystone could not read this file. Choose a PDF, JPEG, PNG or WebP file.';
  if(status===503||status===502||status===504)return `Keystone\u2019s ${kind==='photo'?'photo':'file'} storage isn\u2019t reachable right now. Your ${noun} is fine: tap Try again in a few minutes.`;
  if(status===401)return 'Your session expired. Sign in again before uploading.';
  return `Keystone could not receive this file (error ${status}). Tap Try again.`;
}

export async function getProviderMediaStatus(id:string,signal?:AbortSignal){
  const {data:result}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(id)}/status`,{signal});
  if(!result?.id || result.id!==id)throw new Error('Keystone returned an invalid file status.');
  return result;
}

export async function requestProviderMediaScan(id:string){
  const {data:result}=await api.post<ProviderMediaRecord>(`/media/${encodeURIComponent(id)}/scan`,{});
  if(!result?.id || result.id!==id)throw new Error('Keystone returned an invalid scan status.');
  return result;
}

export async function publishPortfolioSubmission(providerId:string,mediaId:string,title:string,description?:string){
  const {data:status}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(mediaId)}/status`);
  if(status?.id!==mediaId || status.state!=='AVAILABLE')
    throw new Error('This file has not passed the Keystone security scan yet.');
  const {data:item}=await api.post<{id:string;approved:boolean}>(`/providers/${encodeURIComponent(providerId)}/portfolio`,{
    title:title.trim(),description:description?.trim()||undefined,mediaId,
  });
  if(!item?.id)throw new Error('Keystone did not confirm the portfolio submission.');
  return item;
}

/** Raised when Keystone has stored the file but has not finished its security scan in the time the app waits. */
export class ScanPendingError extends Error {
  readonly state:string;
  constructor(state:string){
    super('Keystone is still checking this file. Tap Try again in a moment; you will not need to upload it again.');
    this.name='ScanPendingError';this.state=state;
  }
}

function pause(ms:number,signal?:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal?.aborted){reject(new Error('Upload cancelled.'));return;}
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
    const stop=()=>{clearTimeout(timer);reject(new Error('Upload cancelled.'));};
    signal?.addEventListener('abort',stop,{once:true});
  });
}

/**
 * Waits for Keystone's security scan to finish, asking for a scan once when the file is waiting for one. Returns the file once it is
 * AVAILABLE; throws a clear error when Keystone refused the file, and ScanPendingError when the scan is still running after the wait.
 */
export async function waitUntilAvailable(
  id:string,
  options:{signal?:AbortSignal;delays?:readonly number[];sleep?:(ms:number,signal?:AbortSignal)=>Promise<void>;onState?:(state:string)=>void}={},
):Promise<ProviderMediaRecord>{
  const delays=options.delays??SCAN_WAIT_DELAYS_MS,sleep=options.sleep??pause;
  let media=await getProviderMediaStatus(id,options.signal),scanRequested=false,waited=0;
  for(;;){
    options.onState?.(media.state);
    const step=scanStep(media.state);
    if(step==='ready')return media;
    if(step==='failed')throw new Error(fileProblem(media.state)??'Keystone did not accept this file.');
    if(step==='scan'&&!scanRequested){
      scanRequested=true;
      try{media=await requestProviderMediaScan(id);continue;}
      catch{/* The scanner may be busy; keep checking the status instead. */}
    }
    if(waited>=delays.length)throw new ScanPendingError(media.state);
    await sleep(delays[waited]!,options.signal);
    waited+=1;
    media=await getProviderMediaStatus(id,options.signal);
  }
}

export type SubmittedVerification={id:string;status:string;mediaId?:string|null};

/**
 * Creates the verification record that points at this uploaded file, so Keystone staff open the new file from storage through the
 * server. If an earlier attempt reached Keystone but its answer was lost, the existing record for the same file is returned instead
 * of failing, so tapping Try again never leaves the document unsent.
 */
export async function submitVerificationDocument(providerId:string,mediaId:string,documentType:string,notes?:string):Promise<SubmittedVerification>{
  const {data:status}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(mediaId)}/status`);
  if(status?.id!==mediaId || status.state!=='AVAILABLE')
    throw new Error('This file has not passed the Keystone security scan yet.');
  try{
    const {data:item}=await api.post<SubmittedVerification>(`/providers/${encodeURIComponent(providerId)}/verifications`,{
      documentType,notes:notes?.trim()||undefined,mediaId,
    });
    if(!item?.id)throw new Error('Keystone did not confirm the verification submission.');
    return item;
  }catch(cause){
    const existing=await api.get<SubmittedVerification[]>(`/providers/${encodeURIComponent(providerId)}/verifications`)
      .then(({data})=>findSubmission(Array.isArray(data)?data:[],mediaId)).catch(()=>null);
    if(existing)return existing;
    throw cause;
  }
}
