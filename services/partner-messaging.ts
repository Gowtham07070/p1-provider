import { api } from './api';
import { isUUID, safeMessageBody, verifyConversations, verifyMessagePage } from './provider-readiness.mjs';

export type ConversationParticipant={
  userId:string;role:string;name?:string|null;
};
export type PartnerConversation={
  id:string;cursor:string;type:string;inquiryId?:string|null;bookingId?:string|null;eventId?:string|null;
  updatedAt:string;unreadCount:number;archived?:boolean;muted?:boolean;
  participants?:ConversationParticipant[];
  lastMessage?:{id:string;body:string|null;createdAt:string;senderId:string}|null;
};
export type PartnerConversationDetails=Omit<PartnerConversation,'cursor'|'updatedAt'> & {
  access:'participant'|'observer';contactSharing:'RESTRICTED'|'UNLOCKED';
};
export type PartnerMessage={
  id:string;senderId:string;body?:string|null;type?:string;createdAt:string;seq?:number|null;
  deliveryStatus?:'DELIVERED'|'PENDING'|'WITHDRAWN';
  sender?:{userId:string;name?:string|null;role?:string}|null;
  withdrawnAt?:string|null;moderationHiddenAt?:string|null;
};
export type PartnerMessagePage={messages:PartnerMessage[];nextCursor:string|null};
const limit=30;
export const partnerMessaging={
  list: async(cursor?:string,signal?:AbortSignal)=>{
    const {data}=await api.get<PartnerConversation[]>('/conversations',{params:{limit,...(cursor?{cursor}:{})},signal});
    const rows=verifyConversations(data);
    if(rows.some(row=>typeof row.cursor!=='string'||(row.unreadCount!==undefined&&(!Number.isInteger(row.unreadCount)||row.unreadCount<0))))
      throw new Error('Keystone returned invalid message list metadata.');
    return rows;
  },
  get: async(id:string,signal?:AbortSignal)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.get<PartnerConversationDetails>(`/conversations/${encodeURIComponent(id)}`,{signal});
    if(data?.id!==id||!['participant','observer'].includes(data.access))
      throw new Error('Keystone returned invalid conversation access details.');
    return data;
  },
  messages: async(id:string,cursor?:string,signal?:AbortSignal)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.get<PartnerMessagePage>(`/conversations/${encodeURIComponent(id)}/messages`,{
      params:{limit,...(cursor?{cursor}:{})},signal,
    });
    return verifyMessagePage(data);
  },
  send: async(id:string,body:string,clientMessageId:string)=>{
    if(!isUUID(id)||!isUUID(clientMessageId))throw new Error('Invalid conversation or retry reference.');
    const {data}=await api.post<PartnerMessage>(`/conversations/${encodeURIComponent(id)}/messages`,{
      body:safeMessageBody(body),clientMessageId,
    });
    if(!isUUID(data?.id))throw new Error('Keystone did not confirm the message reference. Reload this conversation before retrying.');
    return data;
  },
  markRead:async(id:string)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.post<{conversationId:string;unreadCount:number}>(`/conversations/${encodeURIComponent(id)}/read`,{});
    if(data?.conversationId!==id||!Number.isInteger(data.unreadCount))
      throw new Error('Keystone did not confirm your read position.');
    return data;
  },
  /** Assigned vendors can only join an event thread that actually exists and the backend authorizes. */
  joinAssignedEvent:async(id:string)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.post<PartnerConversationDetails>(`/conversations/${encodeURIComponent(id)}/join`,{});
    if(data?.id!==id)throw new Error('Keystone did not confirm event conversation membership.');
    return data;
  }
};
