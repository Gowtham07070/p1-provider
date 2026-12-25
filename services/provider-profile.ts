import { api } from './api';

export type ProviderSelf = {
  id:string;businessName:string;
  /** Sent by backends from Dec 2026; undefined on older ones. */
  description?:string|null;yearsInBusiness?:number|null;address?:string|null;city?:string|null;
  latitude?:number|null;longitude?:number|null;areas?:Array<{id:string;city:string;locality?:string|null;pincode?:string|null}>;
};
export type UpdateBusinessDetails = {
  businessName?:string;description?:string;yearsInBusiness?:number;startingPrice?:string;
};
export const providerProfile = {
  // This authenticated endpoint resolves the real provider profile ID for the logged-in account.
  mine: (signal?:AbortSignal) => api.get<ProviderSelf>('/providers/me/location',{signal}).then(response=>{
    if(!response.data?.id || !response.data.businessName)throw new Error('The server did not return your provider profile.');
    return response.data;
  }),
  saveLocation: (id:string,body:{latitude:number;longitude:number;city:string;address:string})=>
    api.patch<ProviderSelf>(`/providers/${encodeURIComponent(id)}/location`,body).then(response=>{
      if(response.data?.id!==id||!Number.isFinite(response.data?.latitude)||!Number.isFinite(response.data?.longitude))
        throw new Error('Keystone did not confirm the location update.');
      return response.data;
    }),
  /** Whether Keystone has verified the business. Read from the partner's own profile, published or not: a verified name is locked. */
  verificationStatus: (signal?:AbortSignal) => api.get<{verificationStatus?:string|null}>('/providers/me/profile',{signal}).then(response=>response.data?.verificationStatus ?? null),
  save: (id:string,body:UpdateBusinessDetails) => api.patch<{id:string;businessName:string}>(`/providers/${encodeURIComponent(id)}`,body).then(response=>{
    if(!response.data?.id)throw new Error('The server did not confirm your provider profile update.');
    return response.data;
  }),
};
