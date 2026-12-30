import { partnerMessaging, type ChatAction, type ChatBlock, type PartnerConversation, type PartnerConversationDetails, type PartnerMessage } from './partner-messaging';

/**
 * Chats this session has already seen, so opening one is instant, like WhatsApp: the chat list, and each chat's details and latest
 * messages. Screens draw from here straight away and refresh in the background. When the chat list loads, the newest chats are
 * fetched ahead of time, so even the first tap on a chat opens it fully drawn.
 *
 * It lives in memory only and belongs to one account: a different account, or signing out, empties it, so one partner never sees
 * another's messages, and nothing is left on the phone afterwards.
 */
export type CachedThread = { details?: PartnerConversationDetails; messages: PartnerMessage[]; nextCursor: string | null };

const MAX_THREADS = 40;
const PREFETCH = 8;

let owner: string | null = null;
let list: PartnerConversation[] | undefined;
const threads = new Map<string, CachedThread>();
/** Chats being read ahead, each with its own token: a read-ahead whose token is gone (forget) keeps nothing. */
const inFlight = new Map<string, object>();
/** Chat actions taken inside a chat (its ⋮ menu) and confirmed by Keystone, for Messages to show as soon as it comes back into view. */
let noted: Array<{ id: string; key: ChatAction; blocked: ChatBlock; at: number }> = [];

function session(userId: string) {
  if (owner !== userId) { owner = userId; list = undefined; threads.clear(); inFlight.clear(); noted = []; }
}

/** Newest first, one row per message (a later copy of the same message wins). */
export function mergeMessages(...pages: PartnerMessage[][]): PartnerMessage[] {
  const byId = new Map<string, PartnerMessage>();
  for (const page of pages) for (const row of page) byId.set(row.id, { ...byId.get(row.id), ...row });
  return [...byId.values()].sort((a, b) => Number(b.seq || 0) - Number(a.seq || 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export const chatCache = {
  list(userId: string | undefined): PartnerConversation[] | undefined {
    if (!userId) return undefined;
    session(userId);
    return list;
  },
  setList(userId: string, rows: PartnerConversation[]) {
    session(userId);
    list = rows;
  },
  /** The chat as last seen, or undefined if this session has not loaded it. */
  thread(userId: string | undefined, id: string | undefined): CachedThread | undefined {
    if (!userId || !id) return undefined;
    session(userId);
    return threads.get(id);
  },
  /** The chat's row in the chat list: enough to draw its header (who it is with) before its details arrive. */
  summary(userId: string | undefined, id: string | undefined): PartnerConversation | undefined {
    if (!userId || !id) return undefined;
    session(userId);
    return list?.find(row => row.id === id);
  },
  setThread(userId: string, id: string, thread: CachedThread) {
    session(userId);
    threads.delete(id);
    threads.set(id, thread);
    // Keep the most recently used chats; the oldest fall out first.
    while (threads.size > MAX_THREADS) threads.delete(threads.keys().next().value as string);
  },
  /** Drops a chat the partner deleted, and any read-ahead of it under way, so its old messages never open again from here. */
  forget(userId: string, id: string) {
    session(userId);
    threads.delete(id);
    inFlight.delete(id);
  },
  /**
   * Loads the newest chats that are not cached yet, a few at a time, in the background. Reading ahead never marks anything as read:
   * only opening a chat does. A failure is ignored: the chat then loads when it is opened.
   */
  prefetch(userId: string, ids: string[]) {
    session(userId);
    const todo = ids.slice(0, PREFETCH).filter(id => !threads.has(id) && !inFlight.has(id));
    const next = async (): Promise<void> => {
      const id = todo.shift();
      if (!id) return;
      const token = {};
      inFlight.set(id, token);
      try {
        const [details, page] = await Promise.all([partnerMessaging.get(id), partnerMessaging.messages(id)]);
        if (owner === userId && inFlight.get(id) === token && !threads.has(id)) chatCache.setThread(userId, id, { details, messages: mergeMessages(page.messages), nextCursor: page.nextCursor });
      } catch { /* Loads on open instead. */ } finally { if (inFlight.get(id) === token) inFlight.delete(id); }
      if (owner === userId) await next();
    };
    void Promise.all([next(), next(), next()]);
  },
  /** A chat action taken inside the chat, once Keystone confirmed it. A deleted chat's kept messages go at once. */
  noteAction(userId: string, id: string, key: ChatAction, blocked: ChatBlock = null) {
    session(userId);
    if (key === 'delete') { threads.delete(id); inFlight.delete(id); }
    noted.push({ id, key, blocked, at: Date.now() });
  },
  /** The actions noted since Messages last looked, oldest first; each is handed over once. */
  takeActions(userId: string) {
    session(userId);
    const out = noted; noted = [];
    return out;
  },
  clear() { owner = null; list = undefined; threads.clear(); inFlight.clear(); noted = []; },
};
