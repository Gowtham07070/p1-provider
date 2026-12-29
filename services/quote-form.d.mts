export type QuoteMode = 'items' | 'pdf';
export type QuoteLine = { title: string; quantity: number; unitPrice: string };
export type PaymentPlan = '30' | '50' | 'full' | 'custom';
export type QuoteForm = {
  mode: QuoteMode; items: QuoteLine[]; total: string; validUntil: string; tax: string; discount: string; hasPdf: boolean;
  inclusions?: string; exclusions?: string; paymentTerms?: string; cancellationTerms?: string;
  /** How the customer pays (default '30'); `customAdvance` is the advance typed for 'custom'. */
  paymentPlan?: PaymentPlan; customAdvance?: string;
  /** The enquiry's event date, for the balance due date. */
  eventDate?: string | null;
};
export type QuotePaymentPolicy = { version: 1; advanceAmountPaise: number; balanceDueAt?: string };
export declare const PAYMENT_PLANS: readonly (readonly [PaymentPlan, string])[];
export declare const DEFAULT_PAYMENT_PLAN: PaymentPlan;
export declare const BALANCE_DAYS_BEFORE_EVENT: number;
export declare function quoteTotalPaise(form: QuoteForm): number;
export declare function planAdvancePaise(plan: PaymentPlan, totalPaise: number, customAdvance?: string): number;
export declare function balanceDueAt(eventDate: string | Date | null | undefined, now?: Date): string | null;
export declare function paymentPolicy(form: QuoteForm, now?: Date): QuotePaymentPolicy | null;
export declare function planSummary(form: QuoteForm, now?: Date): { advance: number; balance: number; dueDay: string | null } | null;
export declare function planFromPolicy(policy: { advanceAmountPaise?: number } | null | undefined, totalPaise: number): { paymentPlan: PaymentPlan; customAdvance: string };
export declare const PDF_ITEM_TITLE: string;
export declare const VALIDITY_PRESETS: readonly number[];
export declare const DEFAULT_VALIDITY_DAYS: number;
export declare const MAX_ITEMS: number;
export declare function isoDay(date: Date): string;
export declare function validUntilIn(days: number, now?: Date): string;
export declare function presetFor(day: string, now?: Date): number | null;
export declare function dayLabel(day: string | null | undefined): string;
export declare function cleanAmount(text: string | null | undefined): string;
export declare function money(text: string | null | undefined): string | null;
export declare function estimate(items: readonly { quantity: number; unitPrice: string }[] | null | undefined, tax?: string, discount?: string): { subtotal: number; total: number };
export declare function isPdfQuote(quote: { items?: readonly { title?: string }[] } | null | undefined): boolean;
export declare function quoteProblem(form: QuoteForm, now?: Date): string;
export declare function quotePayload(form: QuoteForm): {
  validUntil: string; currency: 'INR'; items: { title: string; quantity: number; unitPrice: string }[];
  taxAmount?: string; discountAmount?: string; inclusions?: string; exclusions?: string; paymentTerms?: string; cancellationTerms?: string;
  paymentPolicy?: QuotePaymentPolicy;
};
export declare function fileSize(bytes: number | null | undefined): string;
