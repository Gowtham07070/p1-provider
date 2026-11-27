import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { api, API_BASE_URL, accessToken } from './api';
import { getMediaUploadPolicy, validatePickedMediaFile } from './media-upload-policy';

export type ProviderUploadContext = 'VENDOR_PORTFOLIO' | 'VERIFICATION_DOCUMENT';
export type PickedProviderFile = {uri:string;name:string;size?:number|null;mimeType?:string|null};
export type ProviderMediaRecord = {
  id:string;context:string;state:string;attached:boolean;public:boolean;
  moderation?:{status:string};displayName?:string;
};
type MediaStart = ProviderMediaRecord & {created:boolean};
const storedStates=new Set(['AVAILABLE','QUARANTINED','SCANNING']);

export async function uploadProviderMedia(
  providerId:string, context:ProviderUploadContext,file:PickedProviderFile,signal?:AbortSignal,
):Promise<ProviderMediaRecord>{
  const policy=await getMediaUploadPolicy();
  const permitted=validatePickedMediaFile(policy,context,file);
  if(!permitted.ok)throw new Error(permitted.message);
  if(!file.uri || !file.name.trim() || file.name.length>255)throw new Error('Choose a file with a valid name.');
  if(!Number.isSafeInteger(file.size) || (file.size??0)<12)throw new Error('This file is empty or too small.');
  if(signal?.aborted)throw new Error('Upload cancelled.');
  const nativeFile=new File(file.uri);
  if(!nativeFile.exists || nativeFile.size!==file.size)
    throw new Error('The chosen file is no longer available or its size has changed. Please select it again.');
  const {data:initiated}=await api.post<MediaStart>('/media/uploads',{
    context,contextId:providerId,fileName:file.name.trim(),
    contentType:file.mimeType!.toLowerCase(),sizeBytes:file.size,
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
  if(!response.ok)throw new Error(`Keystone could not receive this file (HTTP ${response.status}). Check the file and retry with a new upload.`);
  const {data:received}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(initiated.id)}/status`,{signal});
  if(!received?.id || received.id!==initiated.id || !storedStates.has(received.state))
    throw new Error('Keystone has not confirmed the file was stored. Check its status before retrying.');
  if(received.state==='QUARANTINED'){
    // A scan is permitted for the owner. Failure means keep it in review; never attach.
    try{
      const {data:scanned}=await api.post<ProviderMediaRecord>(`/media/${encodeURIComponent(received.id)}/scan`,{},{signal});
      if(scanned?.id===received.id)return scanned;
    }catch{
      // Background/manual scanner availability varies; the UI reports actual state.
    }
  }
  return received;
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

export async function submitVerificationDocument(providerId:string,mediaId:string,documentType:string,notes?:string){
  const {data:status}=await api.get<ProviderMediaRecord>(`/media/${encodeURIComponent(mediaId)}/status`);
  if(status?.id!==mediaId || status.state!=='AVAILABLE')
    throw new Error('This file has not passed the Keystone security scan yet.');
  const {data:item}=await api.post<{id:string;status:string}>(`/providers/${encodeURIComponent(providerId)}/verifications`,{
    documentType,notes:notes?.trim()||undefined,mediaId,
  });
  if(!item?.id)throw new Error('Keystone did not confirm the verification submission.');
  return item;
}
