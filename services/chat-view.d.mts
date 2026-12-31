type Person = { userId?: string; name?: string | null };
type ConversationLike = { type?: string | null; participants?: Person[] | null; lastMessage?: { body?: string | null; senderId?: string | null; media?: string | null; card?: string | null } | null };
export declare const MEDIA_PREVIEW: Readonly<Record<'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION', string>>;
type MessageLike = { id: string; senderId?: string | null; type?: string; createdAt: string; seq?: number | null; deliveryStatus?: string; readBy?: unknown[]; card?: string | null; references?: readonly unknown[] | null };
export type ChatRow<M extends MessageLike> =
  | { kind: 'message' | 'system'; key: string; message: M; first: boolean; last: boolean }
  | { kind: 'day'; key: string; label: string };
export declare function otherNames(conversation: ConversationLike | null | undefined, meId?: string | null): string[];
export declare function chatTitle(conversation: ConversationLike | null | undefined, meId?: string | null): string;
export declare function initials(name: string | null | undefined): string;
export declare function hueIndex(key: string | null | undefined): number;
export declare function hasConversation(conversation: (ConversationLike & { unreadCount?: number | null }) | null | undefined): boolean;
export declare function previewText(conversation: ConversationLike | null | undefined, meId?: string | null): string;
export declare function chatDay(iso: string, now?: Date): string;
export declare function bubbleTime(iso: string): string;
export declare function chatRows<M extends MessageLike>(messagesNewestFirst: readonly M[] | null | undefined, now?: Date): ChatRow<M>[];
export declare function deliveryMark(message: MessageLike | null | undefined, meId?: string | null, otherReadSeq?: number): 'pending' | 'delivered' | 'read' | null;
