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
  /** `card`: 'QUOTE' when it is the partner's quote card (its text is Keystone's fixed "Sent you a quote"). */
  lastMessage?:{id:string;body:string|null;createdAt:string;senderId:string;media?:ChatMediaKind|null;card?:'QUOTE'|null}|null;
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
  /** What the message is about: a quote card, and a chat line about a quote, carry its QUOTATION (none once withdrawn or hidden). */
  references?:MessageReference[];
  /** 'QUOTE': the partner's quote card, drawn from its quotation (its text is only Keystone's fixed "Sent you a quote"). */
  card?:'QUOTE'|null;
};
export type QuoteDeclineReason='PRICE'|'OTHER_VENDOR'|'PLANS_CHANGED'|'NOT_A_FIT'|'OTHER';
/**
 * A quotation as this partner may see it now, worked out by Keystone every time messages are read. `version` is its current version (a
 * card for an older one was replaced); `advanceAmountPaise` null means Keystone's default plan (30% when booking); `items` are the first
 * three of `itemCount`; `changeRequested`: the customer asked for changes on the current version; the closure reason is why they declined.
 * `asOf`: when Keystone read it. Of two summaries of one quotation the later read is current, whatever order they came in (none: an
 * older server, older than any with one). `requestOpen` false: the customer closed or cancelled the request, so an open quote or one being
 * revised can no longer be approved, changed or revised (left out by an older server: open). `revisable`: this partner can send a new quote
 * on it now (only ever true for the partner who wrote it; false once another vendor's quote was approved); left out by an older server: false.
 */
export type QuoteSummary={
  status:'SENT'|'VIEWED'|'SELECTED'|'REJECTED'|'WITHDRAWN'|'EXPIRED'|'SUPERSEDED'|'DRAFT'|'UPDATING';
  version:number;currency:string;totalAmount:string|null;advanceAmountPaise:number|null;validUntil:string|null;
  items:{title:string;quantity:number}[];itemCount:number;changeRequested:boolean;
  closureReasonCode:QuoteDeclineReason|null;closureReason:string|null;
  asOf?:string|null;requestOpen?:boolean;revisable?:boolean;
};
/** What a message is about. A QUOTATION names the version its card shows, and the quotation as it is now. */
export type MessageReference={type:string;id:string;label?:string|null;version?:number|null;quote?:QuoteSummary|null};
/**
 * What "Send quote" can do with one of the customer's requests: write a quote, send the draft, send a new quote (REVISE: a new version
 * that replaces an open one, or follows one declined, withdrawn or expired), share the open one again, or nothing.
 */
export type QuoteAction='CREATE'|'SEND'|'REVISE'|'SHARE'|'NONE';
/**
 * `actions`: every action that applies, the main one first (`action` is the first, or NONE). An older server sends only `action`.
 */
export type QuoteOption={
  requestId:string;invitationId:string|null;eventType:string|null;categoryId:string|null;eventDate:string|null;city:string|null;
  locality:string|null;guestCount:number|null;quotation:{id:string;status:string;version:number}|null;action:QuoteAction;
  actions?:QuoteAction[];
};
/** `canQuote` false: the customer has no request this partner can quote. */
export type QuoteOptions={canQuote:boolean;options:QuoteOption[]};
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
  /** The customer's requests this partner can quote in this chat with them, and what to do with each. Only in a chat with a customer. */
  quoteOptions: async(id:string,signal?:AbortSignal)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.get<QuoteOptions>(`/conversations/${encodeURIComponent(id)}/quote-options`,{signal});
    if(typeof data?.canQuote!=='boolean'||!Array.isArray(data.options))throw new Error('Keystone returned invalid quote options.');
    return data;
  },
  /**
   * Every quotation with a card in this chat, as this partner may see it now (their draft included), by quotation id. Read when the chat
   * opens, on each reload, after a quote is shared and on each `conversation:quote` signal, so a card far up the chat is current too.
   */
  quotes: async(id:string,signal?:AbortSignal)=>{
    if(!isUUID(id))throw new Error('Invalid conversation reference.');
    const {data}=await api.get<{quotes:Record<string,QuoteSummary>}>(`/conversations/${encodeURIComponent(id)}/quotes`,{signal});
    const quotes=data?.quotes;
    if(!quotes||typeof quotes!=='object'||Array.isArray(quotes))throw new Error('Keystone returned invalid quotes for this chat.');
    return quotes;
  },
  /**
   * Sends the partner's quote as a card in their chat with its customer (a draft is sent first; an open quote is shared again). Safe to
   * repeat: there is one card per version and chat, and the same one comes back.
   */
  sendQuote: async(quotationId:string)=>{
    if(!isUUID(quotationId))throw new Error('Invalid quote reference.');
    const {data}=await api.post<{conversationId:string;messageId:string}>(`/quotations/${encodeURIComponent(quotationId)}/send-in-chat`,{});
    if(!isUUID(data?.conversationId)||typeof data.messageId!=='string')throw new Error('Keystone did not confirm the quote in the chat. Open the chat to check before trying again.');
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
