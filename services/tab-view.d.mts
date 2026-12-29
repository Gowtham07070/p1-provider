export type TagTone = 'brand' | 'ok' | 'warn' | 'bad' | 'neutral';
export declare function leadStatus(status: string | null | undefined): [label: string, tone: TagTone];
export type LeadStageKey = 'ACTION' | 'ACTIVE' | 'BOOKED' | 'CLOSED';
export declare const LEAD_STAGES: ReadonlyArray<readonly [key: LeadStageKey, label: string, statuses: readonly string[]]>;
type Invite = { status?: string | null; expiresAt?: string | null };
/** The partner's invitation to this lead, when it still waits on their reply and has not run out. */
export declare function replyDue(invite: Invite | null | undefined, now?: number): boolean;
/** A lead's stage; a lead whose invitation still waits on the partner's reply needs action whatever the request's status. */
export declare function leadStage(status: string | null | undefined, invite?: Invite | null, now?: number): LeadStageKey;
export declare const LEAD_FILTERS: ReadonlyArray<readonly [value: 'ALL' | LeadStageKey, label: string]>;
export declare function leadCounts<T extends { status?: string | null }>(rows: readonly T[] | null | undefined, inviteOf?: (row: T) => Invite | null | undefined): Record<'ALL' | LeadStageKey, number>;
export declare function leadSections<T extends { status?: string | null; createdAt?: string | null }>(rows: readonly T[] | null | undefined, inviteOf?: (row: T) => Invite | null | undefined): { key: LeadStageKey; label: string; rows: T[] }[];
export declare function invitationSummary(invitations: ReadonlyArray<{ status?: string | null; expiresAt?: string | null }> | null | undefined, now?: number): { open: number; text: string; urgent?: boolean };
export declare function leadSummary(item: unknown): string;
export declare function leadTitle(item: unknown): string;
export declare function leadWho(item: unknown): string;
export declare function leadWhen(item: unknown, now?: Date): string;
export declare function leadMatches(item: unknown, query: string): boolean;
export declare function conversationKind(type: string | null | undefined): string;
export declare function conversationTime(iso: string, now?: Date): string;
