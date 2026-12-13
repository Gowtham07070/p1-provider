import { api } from './api';
import type { Booking, BookingEventLocation, Conversation, CursorPage, Inquiry, Message, Quotation, QuotationPayload } from './types';
const data = <T>(r: { data: T }) => r.data;
import type { LeadInvitation } from './types';
type RequestConfig={signal?:AbortSignal};
export const inquiries = { list: (config?:RequestConfig) => api.get<Inquiry[]>('/inquiries',{signal:config?.signal}).then(data), get: (id: string,config?:RequestConfig) => api.get<Inquiry>(`/inquiries/${id}`,{signal:config?.signal}).then(data), create: (body: object) => api.post<Inquiry>('/inquiries', body).then(data), close: (id: string) => api.post(`/inquiries/${id}/close`).then(data) };
export const quotations = { list: (inquiryId:string,config?:RequestConfig) => api.get<Quotation[]>(`/inquiries/${inquiryId}/quotations`,{signal:config?.signal}).then(data), get: (id:string,config?:RequestConfig) => api.get<Quotation>(`/quotations/${id}`,{signal:config?.signal}).then(data), create: (inquiryId:string,body:QuotationPayload) => api.post<Quotation>(`/inquiries/${inquiryId}/quotations`,body).then(data), send: (id:string) => api.post<Quotation>(`/quotations/${id}/send`).then(data), revise: (id:string,body:QuotationPayload) => api.post<Quotation>(`/quotations/${id}/revise`,body).then(data), withdraw: (id:string,reason?:string) => api.post<Quotation>(`/quotations/${id}/reject`,reason?{reason}:{}).then(data) };
export const chats = { list: () => api.get<Conversation[]>('/conversations').then(data), messages: (id: string, cursor?: string) => api.get<CursorPage<Message>>(`/conversations/${id}/messages`, { params: { limit: 30, cursor } }).then(({ data: page }) => { if (!page || !Array.isArray(page.messages) || (page.nextCursor !== null && typeof page.nextCursor !== 'string')) throw new Error('The server returned an invalid message page.'); return page; }), send: (id: string, body: string) => api.post(`/conversations/${id}/messages`, { body }).then(data), read: (id: string) => api.post(`/conversations/${id}/read`).then(data) };
export const bookings = { list: (config?:RequestConfig) => api.get<Booking[]>('/bookings',{signal:config?.signal}).then(data).then(rows => Array.isArray(rows) ? rows : []), get: (id:string,config?:RequestConfig) => api.get<Booking>(`/bookings/${id}`,{signal:config?.signal}).then(data), accept: (id:string) => api.post<Booking>(`/bookings/${id}/accept`).then(data), decline: (id:string,reason:string) => api.post<Booking>(`/bookings/${id}/decline`,{reason}).then(data), conversation: (id:string) => api.post<Conversation>(`/bookings/${id}/conversation`).then(data), eventLocation: (id:string,config?:RequestConfig) => api.get<BookingEventLocation>(`/bookings/${id}/event-location`,{signal:config?.signal}).then(data) };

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
