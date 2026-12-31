import type { BookingViewLike } from './booking-view.mjs';
export type TagTone = 'brand' | 'ok' | 'warn' | 'bad' | 'neutral';
export declare function leadStatus(status: string | null | undefined): [label: string, tone: TagTone];
export type LeadStageKey = 'ACTION' | 'ACTIVE' | 'BOOKED' | 'CLOSED';
export declare const LEAD_STAGES: ReadonlyArray<readonly [key: LeadStageKey, label: string, statuses: readonly string[]]>;
type Invite = { status?: string | null; expiresAt?: string | null };
/** The partner's invitation to this lead, when it still waits on their reply and has not run out. */
export declare function replyDue(invite: Invite | null | undefined, now?: number): boolean;
/** A lead's stage; a lead whose invitation still waits on the partner's reply needs action whatever the request's status. */
export declare function leadStage(status: string | null | undefined, invite?: Invite | null, now?: number): LeadStageKey;
export declare function leadTitle(item: unknown): string;

/** The Leads tab's two segments: not quoted yet, and quoted (or booked). */
export type LeadSegmentKey = 'invites' | 'quotes';
export type LeadGroupKey = 'NEEDS' | 'WAITING' | 'BOOKED' | 'PAST';
export declare const LEAD_SEGMENTS: readonly { value: LeadSegmentKey; label: string }[];
export declare const LEAD_GROUPS: Readonly<Record<LeadSegmentKey, ReadonlyArray<readonly [key: LeadGroupKey, label: string]>>>;
type LeadRequestLike = { id: string; status?: string | null; createdAt?: string | null; eventDate?: string | null };
type LeadInviteLike = { id: string; requestId: string; status?: string | null; expiresAt?: string | null; createdAt?: string | null; respondedAt?: string | null; boostPaise?: number | null; requestSnapshot?: Record<string, unknown> };
type LeadBookingLike = BookingViewLike & { inquiryId?: string | null; createdAt?: string | null };
/** One lead: its request, this partner's invitation to it and its newest booking. `inviteUnknown`: the invitations did not load. */
export type LeadItem<R = LeadRequestLike, I = LeadInviteLike, B = LeadBookingLike> = { id: string; request?: R; invite?: I; booking?: B; inviteUnknown?: boolean };
type AnyLeadItem = LeadItem<LeadRequestLike, LeadInviteLike, LeadBookingLike>;
export type LeadCard = {
  title: string; base: string; date: string; status: [label: string, tone: TagTone]; fact: string; tone: TagTone;
  action: { kind: 'reply' | 'quote' | 'answer'; label: string } | null;
  open: { kind: 'invite' | 'booking' | 'enquiry'; id: string };
  priority: string;
};
export declare function leadItems<R extends LeadRequestLike, I extends LeadInviteLike, B extends LeadBookingLike>(
  requests: readonly R[] | null | undefined, invites: readonly I[] | null | undefined, bookings: readonly B[] | null | undefined): LeadItem<R, I, B>[];
export declare function leadSegment(item: AnyLeadItem, now?: number): LeadSegmentKey;
export declare function leadGroup(item: AnyLeadItem, now?: number): LeadGroupKey;
export declare function leadGroups<T extends AnyLeadItem>(items: readonly T[] | null | undefined, segment: LeadSegmentKey, now?: number): { key: LeadGroupKey; label: string; rows: T[] }[];
export declare function leadDay(item: AnyLeadItem, now?: number): string;
export declare function leadCard(item: AnyLeadItem, now?: number): LeadCard;
export declare function leadItemMatches(item: AnyLeadItem, query: string, now?: number): boolean;

export declare function conversationKind(type: string | null | undefined): string;
export declare function conversationTime(iso: string, now?: Date): string;
