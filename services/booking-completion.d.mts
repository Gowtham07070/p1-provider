export type BookingCompletionStatus = 'REPORTED' | 'CONFIRMED_BY_CUSTOMER' | 'VERIFIED_BY_ADMIN' | 'DISPUTED' | 'REJECTED';
/** What GET/POST /bookings/:bookingId/completion answer with. */
export type BookingCompletion = {
  bookingId: string; status: BookingCompletionStatus | (string & {}); verified: boolean; reportedAt: string | null; reportNote: string | null;
  verifiedAt: string | null; version: number;
};
export type CompletionBookingLike = {
  status?: string; providerStatus?: string | null; sourceAgreementType?: string | null; masterPaymentReferenceId?: string | null;
  startAt?: string | null; timeZone?: string | null; customer?: { name?: string | null } | null; customerName?: string | null;
};
export type CompletionPanel = {
  kind: 'notStarted' | 'checking' | 'loadFailed' | 'ready' | 'rejected' | 'waiting' | 'completed' | 'disputed';
  quiet: boolean; tone: 'brand' | 'ok' | 'warn' | 'bad'; icon: 'clock' | 'info' | 'alert' | 'check' | 'checks';
  title: string | null; body: string; note: string | null; action: 'report' | 'retry' | null; actionLabel: string | null;
};
export declare const COMPLETION_NOTE_MAX: number;
export declare const COMPLETION_LOAD_FAILED: string;
export declare const REPORT_FAILED: string;
export declare const REJECTED_TITLE: string;
export declare const DISPUTED_TEXT: string;
export declare function momentText(value: string | Date | null | undefined, booking: CompletionBookingLike | null | undefined, now?: Date): string | null;
export declare function isStandaloneBooking(booking: CompletionBookingLike | null | undefined): boolean;
export declare function completionApplies(booking: CompletionBookingLike | null | undefined): boolean;
export declare function completionPanel(booking: CompletionBookingLike | null | undefined, completion: BookingCompletion | null | undefined, now?: Date, loadError?: string): CompletionPanel | null;
export declare function completionWaitMs(booking: CompletionBookingLike | null | undefined, now?: Date): number | null;
export declare function completionReportBody(note: string | null | undefined): { note?: string };
export declare function isNoCompletion(error: unknown): boolean;
export declare function completionErrorMessage(error: unknown): { message: string; retry: boolean };
