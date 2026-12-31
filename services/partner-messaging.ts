import { api } from './api';
import { MAX_CAPTION } from './chat-media.mjs';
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
  /** `media`: what the latest message carries (its first file's kind, or its place), so a message without text still has a preview. */
  lastMessage?:{id:string;body:string|null;createdAt:string;senderId:string;media?:ChatMediaKind|null}|null;
};
export type ChatMediaKind='IMAGE'|'VIDEO'|'DOCUMENT'|'LOCATION';
/** A file in a message, as Keystone describes it (read through the chat's attachment route, never a public link). */
export type ChatAttachment={mediaId:string;fileName:string;mimeType:string;sizeBytes:number;description?:string|null};
/** A place shared in a message: where the sender was (CURRENT) or a place they picked (PLACE). Never live. */
export type ChatLocation={latitude:number;longitude:number;accuracyMeters:number|null;name:string|null;address:string|null;kind:'CURRENT'|'PLACE'};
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
  /** Photos, videos and documents (none once withdrawn or hidden), and a shared place (null then too). */
  attachments?:ChatAttachment[];location?:ChatLocation|null;
  /** The sender's own retry key: lets the phone match a message that came in live with the one it is still sending. */
  clientMessageId?:string|null;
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
  /**
   * One message with up to five files the partner uploaded for this chat (each already scanned), and the caption as its text (may be
   * empty). The same `clientMessageId` on a retry returns the message already sent instead of posting it twice.
   */
  sendAttachments: async(id:string,mediaIds:string[],caption:string,clientMessageId:string)=>{
    if(!isUUID(id)||!isUUID(clientMessageId))throw new Error('Invalid conversation or retry reference.');
    if(!mediaIds.length||mediaIds.length>5||mediaIds.some(mediaId=>!isUUID(mediaId)))throw new Error('Choose between one and five files to send.');
    const body=caption.trim();
    if(body.length>MAX_CAPTION)throw new Error(`Keep the caption under ${String(MAX_CAPTION).replace(/\B(?=(\d{3})+$)/g,',')} characters.`);
    const {data}=await api.post<PartnerMessage>(`/conversations/${encodeURIComponent(id)}/messages`,{
      body,clientMessageId,attachments:mediaIds.map(mediaId=>({mediaId})),
    });
    if(!isUUID(data?.id))throw new Error('Keystone did not confirm the message reference. Reload this conversation before retrying.');
    return data;
  },
  /** A place (where the partner is, or one found by searching) as a message of its own: no text, no files. */
  sendLocation: async(id:string,location:ChatLocation,clientMessageId:string)=>{
    if(!isUUID(id)||!isUUID(clientMessageId))throw new Error('Invalid conversation or retry reference.');
    const {data}=await api.post<PartnerMessage>(`/conversations/${encodeURIComponent(id)}/messages`,{body:'',clientMessageId,location});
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
  /**
   * The partner's ONE support chat with the Keystone team (pinned at the top of Messages). Keystone opens it the first time and returns the
   * same chat, with its history, every time after, so tapping Keystone Support twice never makes a second one.
   */
  support: async(signal?:AbortSignal)=>{
    const {data}=await api.post<PartnerConversationDetails>('/support/conversations',{category:'OTHER'},{signal});
    if(!isUUID(data?.id)||data.type!=='CUSTOMER_SUPPORT')throw new Error('Keystone did not open your support chat. Try again.');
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
