export type TagTone = 'brand' | 'ok' | 'warn' | 'bad' | 'neutral';
export declare function leadStatus(status: string | null | undefined): [label: string, tone: TagTone];
export declare const LEAD_FILTERS: ReadonlyArray<readonly [value: string, label: string]>;
export declare function leadSummary(item: unknown): string;
export declare function leadMatches(item: unknown, query: string): boolean;
export declare function conversationKind(type: string | null | undefined): string;
export declare function conversationTime(iso: string, now?: Date): string;
