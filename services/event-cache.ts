import { eventApi,type EventTask,type Page,type ProviderEvent } from './events';
const TTL=30_000;type Entry<T>={value:T;at:number};let owner:string|null=null;const eventPages=new Map<string,Entry<Page<ProviderEvent>>>();const taskLists=new Map<string,Entry<EventTask[]>>();
function session(userId:string){if(owner!==userId){owner=userId;eventPages.clear();taskLists.clear()}}
function fresh<T>(entry?:Entry<T>){return entry&&Date.now()-entry.at<TTL?entry.value:undefined}
export const eventCache={
 async events(userId:string,page:number,limit:number,signal?:AbortSignal,force=false){session(userId);const key=`${page}:${limit}`;const cached=!force?fresh(eventPages.get(key)):undefined;if(cached)return cached;const value=await eventApi.list(page,limit,{signal});if(!signal?.aborted&&owner===userId)eventPages.set(key,{value,at:Date.now()});return value},
 async tasks(userId:string,eventId:string,signal?:AbortSignal,force=false){session(userId);const cached=!force?fresh(taskLists.get(eventId)):undefined;if(cached)return cached;const value=await eventApi.tasks(eventId,{signal});if(!signal?.aborted&&owner===userId)taskLists.set(eventId,{value,at:Date.now()});return value},
 invalidateEvent(userId:string,eventId:string){session(userId);taskLists.delete(eventId);eventPages.clear()},
 clear(){owner=null;eventPages.clear();taskLists.clear()},
};
