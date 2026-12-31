import * as SecureStore from 'expo-secure-store';
import { parsePending, type PendingSignUp } from './auth-flow.mjs';

const KEY = 'keystone.pendingSignUp';
/** The last record read or written; `undefined` until the store has been read once in this run. */
let memory: PendingSignUp | null | undefined;
/** Told whenever the record changes, so a screen kept under another (Launch) is already up to date when it shows again. */
const listeners = new Set<(record: PendingSignUp | null) => void>();
const changed = () => listeners.forEach(listener => listener(memory ?? null));

/**
 * The sign-up waiting for its e-mailed code (`{ email, signUpTicket, sentAt, codeSent }`), kept in SecureStore so a restart does not lose the
 * code step or the ticket that keeps the sign-up password. Written when sign-up succeeds or a sign-in answers EMAIL_NOT_VERIFIED; removed
 * after a successful verify. A store that cannot be read or written only loses this convenience.
 */
export const pendingSignUp = {
  /** What is known without reading the store (null when nothing, or not read yet). */
  peek: (): PendingSignUp | null => memory ?? null,
  load: async (): Promise<PendingSignUp | null> => {
    const before = memory;
    try { memory = parsePending(await SecureStore.getItemAsync(KEY)); } catch { memory = null; }
    if (memory?.sentAt !== before?.sentAt || memory?.email !== before?.email) changed();
    return memory;
  },
  /** Calls `listener` with the record whenever it is saved, cleared or first read; returns the unsubscribe. */
  subscribe: (listener: (record: PendingSignUp | null) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  save: async (record: PendingSignUp) => {
    memory = record;
    changed();
    try { await SecureStore.setItemAsync(KEY, JSON.stringify(record)); } catch { /* kept in memory for this run */ }
  },
  clear: async () => {
    memory = null;
    changed();
    try { await SecureStore.deleteItemAsync(KEY); } catch { /* nothing to remove */ }
  },
};
