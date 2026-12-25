export declare const TOO_MANY: string;
export declare const THROTTLER_TEXT: string;
export declare function parseRetryAfter(value: unknown, now?: number): number | null;
export declare function tooManyMessage(retryAfterSeconds?: number | null): string;
export declare function isRouteThrottle(status: number, message: unknown): boolean;
export declare function apiErrorFields(status: number, payload: unknown, retryAfter: unknown, fallback?: string): {
  message: string; code?: string; reason?: string; context?: Record<string, unknown>; requestId?: string; details?: unknown[]; retryAfterSeconds?: number;
};
