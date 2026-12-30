export type MediaKind = 'IMAGE' | 'VIDEO' | 'DOCUMENT';
/** A file chosen on the phone for a chat, before it is uploaded. */
export type PickedChatFile = {
  uri: string; name: string; size: number | null; mimeType: string; kind: MediaKind;
  width?: number | null; height?: number | null; durationMs?: number | null;
};
export type PlaceInput = { latitude: number; longitude: number; accuracyMeters?: number | null; name?: string | null; address?: string | null; kind?: 'CURRENT' | 'PLACE' };
export type PlacePayload = { latitude: number; longitude: number; accuracyMeters: number | null; name: string | null; address: string | null; kind: 'CURRENT' | 'PLACE' };
type FileLike = { mediaId: string; fileName?: string; mimeType?: string; sizeBytes?: number; description?: string | null };
type MessageLike = { attachments?: readonly FileLike[] | null; location?: PlacePayload | null } | null | undefined;
export type MediaTile<F extends FileLike = FileLike> = F & { kind: MediaKind };
export type OutgoingLike = { state: 'uploading' | 'sending' | 'failed'; error?: string; progress?: { done: number; total: number } | null; files?: readonly { kind: MediaKind }[] };

export declare const MAX_ATTACHMENTS: number;
export declare const MAX_VIDEO_SECONDS: number;
export declare const MAX_VIDEO_BYTES: number;
export declare const IMAGE_LONG_EDGE: number;
export declare const IMAGE_QUALITY: number;
export declare const MAX_IMAGE_BYTES: number;
export declare const MAX_DOCUMENT_BYTES: number;
export declare const MAX_CAPTION: number;
export declare const CHAT_SCAN_DELAYS_MS: readonly number[];
export declare function uploadTimeoutMs(bytes: number | null | undefined): number;
export declare const MEDIA_LOCKED_TITLE: string;
export declare const MEDIA_LOCKED_MESSAGE: string;

export declare function mediaKind(mimeType: string | null | undefined): MediaKind | null;
export declare function pickedMedia(assets: readonly unknown[] | null | undefined): PickedChatFile[];
export declare function pickedDocument(asset: unknown): PickedChatFile | null;
export declare function videoProblem(file: { mimeType?: string | null; durationMs?: number | null; size?: number | null } | null | undefined): string | null;
export declare function videoTypeFromHeader(bytes: ArrayLike<number> | null | undefined): 'video/mp4' | 'video/quicktime' | null;
export declare function documentProblem(file: { mimeType?: string | null; name?: string | null; size?: number | null } | null | undefined): string | null;
export declare function imageProblem(size: number | null | undefined): string | null;
export declare function imageResize(width: number | null | undefined, height: number | null | undefined): { width: number } | { height: number } | null;
export declare function jpegName(name: string | null | undefined): string;
export declare function fileSizeLabel(bytes: number | null | undefined): string;
export declare function durationLabel(ms: number | null | undefined): string;
export declare function attachmentPath(conversationId: string, messageId: string, mediaId: string): string;
export declare function safeFileName(name: string | null | undefined, fallback?: string): string;
export declare function validCoordinates(latitude: unknown, longitude: unknown): boolean;
export declare function messageLocation(message: MessageLike): PlacePayload | null;
export declare function messageMedia<F extends FileLike>(message: { attachments?: readonly F[] | null; location?: PlacePayload | null } | null | undefined): {
  visual: MediaTile<F>[]; documents: MediaTile<F>[]; location: PlacePayload | null; any: boolean;
};
export declare function tileGrid<T>(visual: readonly T[] | null | undefined): { shown: T[]; more: number };
export declare function mediaSummary(message: MessageLike): string;
export declare function locationPayload(input: PlaceInput | null | undefined): PlacePayload;
export declare function accuracyLabel(meters: number | null | undefined): string;
export declare function coordinateLabel(place: { latitude: number; longitude: number } | null | undefined): string;
export declare function locationLines(place: PlacePayload | null | undefined): { title: string; detail: string };
export declare function mapsSearchUrl(place: { latitude: number; longitude: number }): string;
export declare function directionsUrl(place: { latitude: number; longitude: number }): string;
export declare function placeFromGeocode(geocode: unknown): { name: string | null; address: string | null };
export declare function mediaRefusal(error: unknown): string | null;
export declare function uploadProblem(status: number, reason?: string | null): string;
export declare function rejectionProblem(stateReason: string | null | undefined): string;
export declare function startProblem(error: unknown): string | null;
export declare function attachRetry(error: unknown): { retry: 'restart' | 'recheck'; message: string } | null;
export declare function outgoingStatus(outgoing: OutgoingLike | null | undefined): string;
