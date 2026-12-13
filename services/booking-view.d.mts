export type BookingTone = 'warn' | 'brand' | 'ok' | 'bad' | 'neutral';
export type BookingViewLike = {
  id?: string; _id?: string; status?: string; providerStatus?: string | null; startAt?: string | null; endAt?: string | null;
  eventDate?: string | null; timeZone?: string | null; providerRespondBy?: string | null; agreedTotalPaise?: number | null;
  advanceRequiredPaise?: number | null; agreedAmount?: string | null; agreementSnapshot?: { totalAmount?: string | number | null } | null;
};
export declare const DEFAULT_TIME_ZONE: string;
export declare function bookingId(booking: BookingViewLike | null | undefined): string | null;
export declare function needsAnswer(booking: BookingViewLike | null | undefined): boolean;
export declare function bookingStatus(booking: BookingViewLike | null | undefined): [string, BookingTone];
export declare function bookingWhen(booking: BookingViewLike | null | undefined): string | null;
export declare function respondByText(booking: BookingViewLike | null | undefined): string | null;
export declare function bookingTotal(booking: BookingViewLike | null | undefined): number | null;
export declare function bookingAdvance(booking: BookingViewLike | null | undefined): number | null;
export declare function groupBookings<T extends BookingViewLike>(bookings: T[] | null | undefined, now?: Date): { answer: T[]; upcoming: T[]; past: T[] };
export type EventLocationResult = { shared: boolean; reason?: string; location?: { venue?: string | null; locality?: string | null; city?: string | null; latitude?: number | null; longitude?: number | null } | null };
export declare function eventLocationText(result: EventLocationResult | null | undefined): string | null;
