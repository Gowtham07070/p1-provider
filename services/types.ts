export interface Category { id: string; name: string; slug: string; description?: string }
export interface ServiceArea { city: string; locality?: string }
export interface Service { id: string; name?: string; description?: string; price?: string }
export interface Provider { id: string; businessName: string; description?: string; startingPrice?: string; verificationStatus?: string; services?: Service[]; averageRating?: number; portfolio?: { id: string; imageUrl?: string; url?: string }[] }
export interface CursorPage<T> { messages: T[]; nextCursor: string | null }
export type LeadStatus='INVITED'|'VIEWED'|'INTERESTED'|'CLARIFICATION_REQUESTED'|'DECLINED'|'QUOTED'|'EXPIRED'|'CLOSED';
export interface LeadInvitation { id:string; requestId:string; providerId:string; providerUserId:string; wave:number; status:LeadStatus; expiresAt:string; createdAt:string; updatedAt?:string; viewedAt?:string|null; respondedAt?:string|null; responseNote?:string|null; requestSnapshot?:Record<string,unknown> }
export type InquiryStatus='NEW'|'ASSIGNED'|'AWAITING_CUSTOMER'|'QUALIFIED'|'PROVIDER_MATCHING'|'QUOTATION_PENDING'|'CONVERTED'|'CLOSED';
export interface PersonSummary { id:string;name?:string;email?:string;phone?:string }
export interface Inquiry { id:string;customerId?:string;city:string;locality?:string|null;venue?:string|null;guestCount?:number|null;status:InquiryStatus;category?:Category|null;eventDate?:string|null;budgetMin?:string|null;budgetMax?:string|null;currency?:string;requirements?:string|null;customer?:PersonSummary;createdAt?:string;updatedAt?:string;quotations?:Array<Pick<Quotation,'id'|'providerId'|'version'|'totalAmount'|'status'>> }
export type QuotationStatus='DRAFT'|'SENT'|'VIEWED'|'SELECTED'|'REJECTED'|'EXPIRED'|'SUPERSEDED'|'WITHDRAWN';
export interface QuotationItem { id?:string;title:string;quantity:number;unitPrice:string;total?:string }
export interface QuotationPayload { validUntil:string;currency?:string;taxAmount?:string;discountAmount?:string;inclusions?:string;exclusions?:string;paymentTerms?:string;cancellationTerms?:string;items:Array<Pick<QuotationItem,'title'|'quantity'|'unitPrice'>> }
export interface Quotation { id:string;inquiryId:string;providerId:string;status:QuotationStatus;version:number;currency:string;subtotal:string;taxAmount:string;discountAmount:string;totalAmount:string;validUntil:string;provider?:Provider;inquiry?:Inquiry;items:QuotationItem[];inclusions?:string|null;exclusions?:string|null;paymentTerms?:string|null;cancellationTerms?:string|null;createdAt?:string;updatedAt?:string }
export type BookingStatus='REQUESTED'|'AWAITING_VENDOR'|'AWAITING_PAYMENT'|'CONFIRMED'|'CANCELLED'|'EXPIRED'|'IN_PROGRESS'|'COMPLETED'|'DISPUTED';
export interface BookingHistory { id:string;fromStatus?:BookingStatus|null;toStatus:BookingStatus;reason?:string|null;createdAt:string }
export interface Booking { id:string;providerStatus?:'PENDING'|'ACCEPTED'|'DECLINED'|'CANCELLED'; history?:Array<{_id?:string;id?:string;previousStatus?:string|null;nextStatus:string;reason?:string|null;createdAt:string}>;reference?:string;inquiryId?:string;eventId?:string|null;status:BookingStatus;agreedAmount:string;currency?:string;eventDate?:string|null;city?:string;location?:string;provider?:Provider;customer?:PersonSummary;acceptedQuotation?:Quotation;quotation?:Quotation;histories?:BookingHistory[];confirmedAt?:string|null;completedAt?:string|null;createdAt?:string }
export interface Conversation { id: string; inquiry?: Inquiry; provider?: Provider; lastMessage?: { body: string; createdAt: string }; updatedAt?: string }
export interface Message { id: string; body: string; createdAt: string; sender?: { id: string; fullName?: string; role?: string }; type?: string }
