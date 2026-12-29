import { api } from './api';
import { isUUID, safeMessageBody, verifyConversations, verifyMessagePage } from './provider-readiness.mjs';

export type ConversationParticipant={
  userId:string;role:string;name?:string|null;
};
export type PartnerConversation={
  id:string;cursor:string;type:string;inquiryId?:string|null;bookingId?:string|null;eventId?:string|null;
  updatedAt:string;unreadCount:number;archived?:boolean;muted?:boolean;
  /** Pinned to the top of this partner's Messages (at most three). */
  pinned?:boolean;pinnedAt?:string|null;
  /** A booking chat with a customer: whether the partner blocked them, or they blocked the partner. */
  blocked?:ChatBlock;
  participants?:ConversationParticipant[];
  lastMessage?:{id:string;body:string|null;createdAt:string;senderId:string}|null;
};
export type ChatBlock='BY_ME'|'BY_THEM'|null;
export type ChatAction='pin'|'unpin'|'archive'|'unarchive'|'block'|'unblock'|'delete';
export type PartnerConversationDetails=Omit<PartnerConversation,'cursor'|'updatedAt'> & {
  access:'participant'|'observer';contactSharing:'RESTRICTED'|'UNLOCKED';
  /** When this partner deleted the chat: what came before is hidden from them, so the phone drops what it kept from before then. */
  clearedAt?:string|null;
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
  /** The partner's archived chats, newest activity first. */
  archived: async(cursor?:string,signal?:AbortSignal)=>{
    const {data}=await api.get<PartnerConversation[]>('/conversations',{params:{limit,archived:true,...(cursor?{cursor}:{})},signal});
    return verifyConversations(data);
  },
  /**
   * A chat action of the Messages list (long press), as in WhatsApp. All but block are for this partner only; block stops both the partner
   * and the customer from writing in their booking chats, and Keystone staff are told. Delete removes the chat and what was in it from the
   * partner's Messages until someone writes again; the customer and Keystone keep theirs.
   */
  act: async(id:string,action:ChatAction)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.post<{conversationId:string;pinned?:boolean;archived?:boolean;deleted?:boolean;blocked?:ChatBlock}>(`/conversations/${encodeURIComponent(id)}/${action}`,{});
    if(data?.conversationId!==id)throw new Error('Keystone did not confirm the change to this chat.');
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
