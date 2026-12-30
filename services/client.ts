import { api } from './api';
import type { Booking, BookingEventLocation, Conversation, CursorPage, Inquiry, Message, Quotation, QuotationPayload } from './types';
const data = <T>(r: { data: T }) => r.data;
/** An id placed in a request path, encoded so it can never add a path segment or query of its own. */
const seg = (id: string) => encodeURIComponent(String(id));
import type { LeadInvitation } from './types';
import type { BookingCompletion } from './booking-completion.mjs';
type RequestConfig={signal?:AbortSignal};
export const inquiries = { list: (config?:RequestConfig) => api.get<Inquiry[]>('/inquiries',{signal:config?.signal}).then(data), get: (id: string,config?:RequestConfig) => api.get<Inquiry>(`/inquiries/${seg(id)}`,{signal:config?.signal}).then(data), create: (body: object) => api.post<Inquiry>('/inquiries', body).then(data), close: (id: string) => api.post(`/inquiries/${seg(id)}/close`).then(data) };
export const quotations = { list: (inquiryId:string,config?:RequestConfig) => api.get<Quotation[]>(`/inquiries/${seg(inquiryId)}/quotations`,{signal:config?.signal}).then(data), get: (id:string,config?:RequestConfig) => api.get<Quotation>(`/quotations/${seg(id)}`,{signal:config?.signal}).then(data), create: (inquiryId:string,body:QuotationPayload) => api.post<Quotation>(`/inquiries/${seg(inquiryId)}/quotations`,body).then(data), send: (id:string) => api.post<Quotation>(`/quotations/${seg(id)}/send`).then(data), revise: (id:string,body:QuotationPayload) => api.post<Quotation>(`/quotations/${seg(id)}/revise`,body).then(data), changeRequests: (id:string,config?:RequestConfig) => api.get<QuoteChangeRequest[]>(`/quotations/${seg(id)}/change-requests`,{signal:config?.signal}).then(data), withdraw: (id:string,reason?:string) => api.post<Quotation>(`/quotations/${seg(id)}/reject`,reason?{reason}:{}).then(data) };
export const chats = { list: () => api.get<Conversation[]>('/conversations').then(data), messages: (id: string, cursor?: string) => api.get<CursorPage<Message>>(`/conversations/${seg(id)}/messages`, { params: { limit: 30, cursor } }).then(({ data: page }) => { if (!page || !Array.isArray(page.messages) || (page.nextCursor !== null && typeof page.nextCursor !== 'string')) throw new Error('The server returned an invalid message page.'); return page; }), send: (id: string, body: string) => api.post(`/conversations/${seg(id)}/messages`, { body }).then(data), read: (id: string) => api.post(`/conversations/${seg(id)}/read`).then(data),
  /** This vendor's one chat with a customer, any time: named by a request sent to them, their quotation or their booking. Contact details stay blocked in it. */
  openDirect: (target: { requestId?: string; quotationId?: string; bookingId?: string }) => api.post<Conversation>('/conversations/direct', target).then(data) };
export const bookings = { list: (config?:RequestConfig) => api.get<Booking[]>('/bookings',{signal:config?.signal}).then(data).then(rows => Array.isArray(rows) ? rows : []), get: (id:string,config?:RequestConfig) => api.get<Booking>(`/bookings/${seg(id)}`,{signal:config?.signal}).then(data), accept: (id:string) => api.post<Booking>(`/bookings/${seg(id)}/accept`).then(data), decline: (id:string,reason:string) => api.post<Booking>(`/bookings/${seg(id)}/decline`,{reason}).then(data), conversation: (id:string) => api.post<Conversation>(`/bookings/${seg(id)}/conversation`).then(data), eventLocation: (id:string,config?:RequestConfig) => api.get<BookingEventLocation>(`/bookings/${seg(id)}/event-location`,{signal:config?.signal}).then(data),
  /** The partner's "done" report for a standalone booking. Keystone answers 404 while none has been sent (see isNoCompletion). */
  completion: (id:string,config?:RequestConfig) => api.get<BookingCompletion>(`/bookings/${seg(id)}/completion`,{signal:config?.signal}).then(data),
  reportCompletion: (id:string,body:{note?:string}) => api.post<BookingCompletion>(`/bookings/${seg(id)}/completion`,body).then(data) };

// The backend returns only invitations owned by the signed-in provider.
// Respond to a specific invitation ID, not an inquiry ID.
export const leads = {
  list: (config?:RequestConfig) => api.get<LeadInvitation[]>('/inquiries/leads/mine',{signal:config?.signal}).then(data),
  get: (id:string, config?:RequestConfig) => api.get<LeadInvitation>(`/inquiries/leads/${encodeURIComponent(id)}`,{signal:config?.signal}).then(data),
  view: (id:string) => api.post<LeadInvitation>(`/inquiries/leads/${encodeURIComponent(id)}/view`,{}).then(data),
  interest: (id:string,note?:string) => api.post<LeadInvitation>(`/inquiries/leads/${encodeURIComponent(id)}/interest`,note?.trim()?{note:note.trim()}:{}).then(data),
  decline: (id:string,note:string) => api.post<LeadInvitation>(`/inquiries/leads/${encodeURIComponent(id)}/decline`,{note:note.trim()}).then(data),
  clarification: (id:string,note:string) => api.post<LeadInvitation>(`/inquiries/leads/${encodeURIComponent(id)}/clarification`,{note:note.trim()}).then(data),
};
/** A customer's request for changes to a quotation they were sent. OPEN until the partner sends a newer version. */
export type QuoteChangeRequest = { id: string; version: number; note: string; state: 'OPEN' | 'ANSWERED' | 'CLOSED'; createdAt?: string };
