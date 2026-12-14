import { api } from './api';

export type ProviderCategory = {id:string;name:string;slug?:string};
export type ProviderArea = {id:string;providerId:string;city:string;locality?:string|null};
export type ProviderService = {
  id:string;providerId:string;categoryId:string;description?:string|null;basePrice?:number|null;
  /** The partner's own name for a service under the Other category; null for every other category (undefined on older servers). */
  customName?:string|null;
};

export const providerManagement = {
  categories: async(signal?:AbortSignal) => {
    const result=(await api.get<ProviderCategory[]>('/categories',{signal})).data;
    if(!Array.isArray(result)||result.some(item=>!item.id||!item.name))throw new Error('Keystone returned an invalid service category list.');
    return result;
  },
  saveService: async(providerId:string,body:{categoryId:string;customName?:string;basePrice?:string;description?:string}) => {
    const result=(await api.post<ProviderService>(`/providers/${encodeURIComponent(providerId)}/services`,body)).data;
    if(!result?.id)throw new Error('Keystone did not confirm the service update.');
    return result;
  },
  addArea: async(providerId:string,body:{city:string;locality?:string}) => {
    const result=(await api.post<ProviderArea>(`/providers/${encodeURIComponent(providerId)}/areas`,body)).data;
    if(!result?.id)throw new Error('Keystone did not confirm the service area.');
    return result;
  },
};
