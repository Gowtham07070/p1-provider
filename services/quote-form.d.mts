export type QuoteMode = 'items' | 'pdf';
export type QuoteLine = { title: string; quantity: number; unitPrice: string };
export type QuoteForm = {
  mode: QuoteMode; items: QuoteLine[]; total: string; validUntil: string; tax: string; discount: string; hasPdf: boolean;
  inclusions?: string; exclusions?: string; paymentTerms?: string; cancellationTerms?: string;
};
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
};
export declare function fileSize(bytes: number | null | undefined): string;
