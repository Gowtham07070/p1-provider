import { api } from './api';
import { isUUID } from './provider-readiness.mjs';
export type VerificationDocument={
  id:string;providerId:string;documentType:string;status:string;notes?:string|null;
  mediaId?:string|null;submittedAt?:string;reviewedAt?:string|null;
};
export const providerVerification={
  records:async(providerId:string,signal?:AbortSignal)=>{
    if(!isUUID(providerId))throw new Error('The provider account reference is invalid.');
    const {data}=await api.get<VerificationDocument[]>(`/providers/${encodeURIComponent(providerId)}/verifications`,{signal});
    if(!Array.isArray(data)||data.some(row=>!isUUID(row?.id)||row.providerId!==providerId||typeof row.status!=='string'))
      throw new Error('Keystone returned an invalid verification record list.');
    return data;
  },
  published:async(providerId:string,signal?:AbortSignal)=>{
    if(!isUUID(providerId))throw new Error('The provider account reference is invalid.');
    try{
      const {data}=await api.get<{id:string}>(`/providers/${encodeURIComponent(providerId)}`,{signal});
      if(data?.id!==providerId)throw new Error('Public profile reference mismatch.');
      return true;
    }catch(error){
      if(error&&typeof error==='object'&&'status' in error&&(error as {status:number}).status===404)return false;
      throw error;
    }
  },
};
