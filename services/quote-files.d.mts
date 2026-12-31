/** A PDF picked in a chat, as the quote form takes it. */
export type HeldQuoteFile = { uri: string; name: string; size: number | null; mimeType: 'application/pdf' };

export declare function holdQuoteFile(file: { uri?: string | null; name?: string | null; size?: number | null; mimeType?: string | null } | null | undefined): string | null;
export declare function heldQuoteFile(key: string | null | undefined): HeldQuoteFile | null;
export declare function releaseQuoteFile(key: string | null | undefined): void;
