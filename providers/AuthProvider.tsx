import { createContext, useContext, useEffect, useState } from 'react';
import { Image } from 'expo-image';
import * as SecureStore from 'expo-secure-store';
import { clearPickedFiles } from '@/services/picked-files';
import { chatOutgoing } from '@/services/chat-outgoing';
import { accessToken, api, ApiError, clearTokens, onSessionExpired, saveTokens } from '@/services/api';
import { disconnectEventRealtime, setEventRealtimeSession } from '@/realtime/events';
import { disconnectConversations } from '@/realtime/conversations';
import { eventCache } from '@/services/event-cache';
import { inviteCache } from '@/services/invite-cache';
import { businessSnapshot } from '@/services/business-snapshot';
import { chatCache } from '@/services/chat-cache';
import { makePending, signInFailure, signUpResponse, ticketFor, verifyNotice, type SignUpResult } from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { disconnectNotificationLive } from '@/services/notification-live';
import { forgetPushRegistration, unregisterFromPush } from '@/services/push';

type User = { id: string; fullName?: string; name?: string; email: string; phone?: string; emailVerifiedAt?: string | null; phoneVerifiedAt?: string | null; phoneVerifiedVia?: 'SMS' | 'STAFF' | null };
/** A sign-up waits for its e-mailed code: no session is given until the code is entered (XAPP-0010). */
export type PendingVerification = SignUpResult;
type Auth = {
  user: User | null; ready: boolean;
  /**
   * Resolve with a commit that opens the signed-in app, so the sign-in animation can finish first. A correct password on an account still
   * waiting for its code rejects with EMAIL_NOT_VERIFIED, after the pending sign-up (with Keystone's ticket) has been kept on the phone.
   */
  signIn: (email: string, password: string) => Promise<() => void>;
  /** Creates the pending account and keeps `{ email, signUpTicket, sentAt }` on the phone, so the code step survives a restart. */
  register: (body: object) => Promise<PendingVerification>;
  /**
   * Activates the account with the code (sending the ticket held for this e-mail, which keeps the sign-up password) and resolves with a
   * commit that opens the signed-in app, as signIn does. `notice` is set when the account was activated without that password.
   */
  verifyEmail: (email: string, code: string) => Promise<{ commit: () => void; notice: string | null }>;
  /** Sends a new code. Keystone refuses during the resend cooldown (429) with a message to show. */
  requestEmailCode: (email: string) => Promise<void>;
  /** Reads the signed-in account again (for example after the phone number changed). */
  refreshUser: () => Promise<void>;
  /**
   * Signs out this phone only. `everywhere` ends every session of the account: Keystone is asked first, while this phone is still signed
   * in, and if that does not get through the phone stays signed in (it rejects) so the partner can try again.
   */
  signOut: (options?: { everywhere?: boolean }) => Promise<void>; requestPasswordReset: (email: string) => Promise<void>;
};
const PROFILE_KEY = 'keystone.profile';
/** A cold backend can take 20 s+ to answer; giving up at 15 s abandoned sign-ups the server went on to complete. */
const AUTH_TIMEOUT = 45_000;
const Context = createContext<Auth | null>(null);
/**
 * Chat photos are private: the ones expo-image keeps (on disk too, by media id) never outlive the session, nor do chat messages still on
 * their way from this phone.
 */
function clearChatMedia() {
  chatOutgoing.clear();
  void Image.clearDiskCache().catch(() => undefined);
  void Image.clearMemoryCache().catch(() => undefined);
}
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(false);
  /** Asks Keystone who is signed in. A session it refuses ends here; a network failure keeps the saved one (the partner may be offline). */
  const verify = async () => {
    try {
      const profile = (await api.get('/auth/me')).data;
      // Signed out while this was in flight: never bring the old session back.
      if (!await SecureStore.getItemAsync('keystone.access')) return;
      setUser(profile); await SecureStore.setItemAsync(PROFILE_KEY, JSON.stringify(profile));
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) { await clearTokens(); await SecureStore.deleteItemAsync(PROFILE_KEY); setUser(null); }
    }
  };
  /**
   * Opens the app from the account saved on this phone, without waiting for the network (the backend can take a while to wake up), and
   * checks the session with Keystone in the background. Only a phone with a token but no saved account waits for the check.
   */
  const load = async () => {
    let checkLater = false;
    try {
      if (await SecureStore.getItemAsync('keystone.access')) {
        let cached: User | null = null;
        try { const raw = await SecureStore.getItemAsync(PROFILE_KEY); cached = raw ? JSON.parse(raw) : null; } catch { cached = null; }
        if (cached?.id) { setUser(cached); checkLater = true; } else await verify();
      }
    } finally { setReady(true); }
    if (checkLater) void verify();
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { onSessionExpired(() => { forgetPushRegistration(); disconnectNotificationLive(); disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); inviteCache.clear(); businessSnapshot.clear(); chatCache.clear(); clearChatMedia(); clearPickedFiles(); void SecureStore.deleteItemAsync(PROFILE_KEY); setUser(null); }); return () => onSessionExpired(null); }, []);
  const establish = async (res: any) => { const access = res.data.accessToken; const refresh = res.data.refreshToken; if (typeof access !== 'string' || typeof refresh !== 'string' || !res.data.user?.id) throw new ApiError('The server returned an invalid session.', 502, 'INVALID_RESPONSE'); disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); inviteCache.clear(); businessSnapshot.clear(); chatCache.clear(); await clearTokens(); await saveTokens(access, refresh); await SecureStore.setItemAsync(PROFILE_KEY,JSON.stringify(res.data.user)); const next = res.data.user as User; return () => { setUser(next); setEventRealtimeSession(next.id, access); }; };
  const signIn = async (email: string, password: string) => {
    let response;
    try { response = await api.post('/auth/login', { email, password }, { timeout: AUTH_TIMEOUT }); }
    catch (cause) {
      // The right password on an account still waiting for its code: keep what Keystone gave (the ticket keeps that password) for the code step.
      const outcome = signInFailure(cause, email);
      if (outcome.kind === 'verify' && outcome.pending.email) await pendingSignUp.save(makePending(outcome.pending));
      throw cause;
    }
    const commit = await establish(response);
    // Signed in, so that account no longer waits for a code (it may have been activated by a password reset).
    if ((await pendingSignUp.load())?.email === email.trim().toLowerCase()) await pendingSignUp.clear();
    return commit;
  };
  return <Context.Provider value={{ user, ready, signIn, register: async (body) => {
    const { data } = await api.post('/auth/register', { ...body, role: 'PROVIDER' }, { timeout: AUTH_TIMEOUT });
    // The account is pending until its code is entered, so no session is kept here.
    const result = signUpResponse(data);
    if (!result) throw new ApiError('The server returned an invalid sign-up response.', 502, 'INVALID_RESPONSE');
    await pendingSignUp.save(makePending({ email: result.email, signUpTicket: result.signUpTicket, codeSent: result.emailSent, expiresInMinutes: result.expiresInMinutes }));
    return result;
  },
  verifyEmail: async (email, code) => {
    const signUpTicket = ticketFor(pendingSignUp.peek() ?? await pendingSignUp.load(), email);
    const response = await api.post('/auth/email-otp/verify', { email, code, ...(signUpTicket ? { signUpTicket } : {}) }, { timeout: AUTH_TIMEOUT });
    const commit = await establish(response);
    await pendingSignUp.clear();
    return { commit, notice: verifyNotice(response.data) };
  },
  requestEmailCode: async (email) => { await api.post('/auth/email-otp/request', { email }, { timeout: AUTH_TIMEOUT }); },
  refreshUser: verify,
  requestPasswordReset: async (email) => { await api.post('/auth/forgot-password', { email }); },
  signOut: async ({ everywhere = false }: { everywhere?: boolean } = {}) => {
    if (everywhere) {
      // Failing while this phone still has its session (offline, no answer) clears nothing, so it can be tried again. A session that had
      // already ended lost its tokens when its refresh was refused, so signing out finishes here.
      try { await api.post('/auth/logout', { everywhere: true }); }
      catch (error) { if (await accessToken()) throw error; }
      // Keystone has turned off every phone's push, and this session can no longer ask it to: the phone only forgets its own.
      forgetPushRegistration();
    }
    // This phone only: unregister needs the session, so it runs before logout; the live count and the rest close in every case.
    try { if (!everywhere) { await unregisterFromPush(); await api.post('/auth/logout'); } } finally { disconnectNotificationLive(); disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); inviteCache.clear(); businessSnapshot.clear(); chatCache.clear(); clearChatMedia(); clearPickedFiles(); await clearTokens(); await SecureStore.deleteItemAsync(PROFILE_KEY); setUser(null); }
  } }}>{children}</Context.Provider>;
}
export const useAuth = () => { const value = useContext(Context); if (!value) throw new Error('AuthProvider is required'); return value; };
