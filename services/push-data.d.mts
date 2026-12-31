export function targetFromPushData(data: unknown): { screen: string; params: Record<string, string> } | null;
export function notificationIdFromPushData(data: unknown): string | null;
export function pushPlan(input: { platform: string; status: string; canAskAgain: boolean; askedBefore: boolean }): 'unsupported' | 'register' | 'ask' | 'ask-later' | 'off';
export function aboutChatAt(data: unknown, path: string | null | undefined): boolean;
export function pushTag(identifier: string | null | undefined): string | null;
