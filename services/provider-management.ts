import { api } from './api';
import type { AreaCatalog, AreaRequestBody } from './area-choice.mjs';

export type ProviderCategory = {id:string;name:string;slug?:string};
/** A service area. `pincode` is null for the whole city and for areas added before pincodes were recorded (undefined on older servers). */
export type ProviderArea = {id:string;providerId:string;city:string;locality?:string|null;pincode?:string|null};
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
  /** The Bengaluru areas, each with its pincode, that partners pick their service areas from. */
  areaCatalog: async(signal?:AbortSignal) => {
    const result=(await api.get<AreaCatalog>('/service-areas/catalog',{signal})).data;
    const valid=result&&typeof result.city==='string'&&typeof result.wholeCityId==='string'&&Array.isArray(result.areas)
      &&result.areas.every(area=>area&&typeof area.id==='string'&&typeof area.name==='string'&&/^[1-9]\d{5}$/.test(String(area.pincode)));
    if(!valid)throw new Error('Keystone returned an invalid list of service areas.');
    return result;
  },
  addArea: async(providerId:string,body:AreaRequestBody|{city:string;locality?:string}) => {
    const result=(await api.post<ProviderArea>(`/providers/${encodeURIComponent(providerId)}/areas`,body)).data;
    if(!result?.id)throw new Error('Keystone did not confirm the service area.');
    return result;
  },
  /** Takes an area off the business's list. */
  removeArea: async(providerId:string,areaId:string) => {
    await api.delete(`/providers/${encodeURIComponent(providerId)}/areas/${encodeURIComponent(areaId)}`);
  },
};
