export type LogoRect = { x: number; y: number; width: number; height: number };
export type GlideOffset = { dx: number; dy: number; scale: number };
export declare const LOGO_HANDOFF_MS: number;
export declare function isFreshArrival(pending: { direction: string; at: number } | null | undefined, direction: string, now: number, reduced: boolean): boolean;
export declare function glideOffset(source: LogoRect, target: LogoRect): GlideOffset;
export declare function sameOffset(a: GlideOffset | null | undefined, b: GlideOffset | null | undefined): boolean;
export declare function localRect(rect: LogoRect, origin: { x: number; y: number }): LogoRect;
export declare function copyPlacement(rect: LogoRect, origin: { x: number; y: number }, size: number): { x: number; y: number; scale: number };
