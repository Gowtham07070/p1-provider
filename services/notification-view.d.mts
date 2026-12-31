import type { IconName } from '@/ui';
export type NotificationTarget = { screen: string; params?: Record<string, string> } | null | undefined;
export declare function routeForTarget(target: NotificationTarget): string | null;
export declare function leadForRequest(invitations: readonly { id: string; requestId: string; wave?: number; createdAt?: string }[] | null | undefined, requestId: string | null | undefined): string | null;
export declare function iconFor(category: string | null | undefined): IconName;
export declare function toneFor(priority: string | null | undefined): 'brand' | 'ok' | 'warn' | 'bad';
export declare function timeAgo(iso: string, now?: Date): string;
export declare function badgeText(count: number): string;
