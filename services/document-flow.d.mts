export type UploadContext = 'VENDOR_PORTFOLIO' | 'VERIFICATION_DOCUMENT';
export type ScanStep = 'ready' | 'scan' | 'wait' | 'failed';
export declare const VERIFICATION_DOCUMENT_TYPES: readonly string[];
export declare const SCAN_WAIT_DELAYS_MS: readonly number[];
export declare function documentTypeLabel(type: string | null | undefined): string;
export declare function uploadIntent(params: Record<string, string | string[] | undefined> | null | undefined): {
  context: UploadContext | null; documentType: string | null; replacing: boolean;
};
export declare function scanStep(state: string | null | undefined): ScanStep;
export declare function fileProblem(state: string | null | undefined): string | null;
export declare function findSubmission<T extends { id: string; mediaId?: string | null }>(records: readonly T[] | null | undefined, mediaId: string | null | undefined): T | null;
export declare function sendProblem(input: { context: UploadContext | null; documentType: string | null; title: string; file: unknown }): string | null;
export declare const MAX_PORTFOLIO_BATCH: number;
export declare function photoFiles(assets: readonly { uri: string; fileName?: string | null; fileSize?: number | null; mimeType?: string | null; type?: string | null }[] | null | undefined): { uri: string; name: string; size: number | null; mimeType: string | null }[];
export declare function mergePicked<T extends { uri: string; name: string; size?: number | null }>(existing: readonly T[] | null | undefined, picked: readonly T[] | null | undefined, max?: number): { files: T[]; dropped: number };
export declare function portfolioItemTitle(base: string, index: number, count: number): string;
