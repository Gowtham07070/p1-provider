import { createContext, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { clearPickedFiles } from '@/services/picked-files';
import { api, ApiError, clearTokens, onSessionExpired, saveTokens } from '@/services/api';
import { disconnectEventRealtime, setEventRealtimeSession } from '@/realtime/events';
import { disconnectConversations } from '@/realtime/conversations';
import { eventCache } from '@/services/event-cache';

type User = { id: string; fullName?: string; name?: string; email: string; phone?: string };
type Auth = { user: User | null; ready: boolean; /** Resolve with a commit that opens the signed-in app, so the sign-in animation can finish first. */ signIn: (email: string, password: string) => Promise<() => void>; register: (body: object) => Promise<() => void>; signOut: () => Promise<void>; requestPasswordReset: (email: string) => Promise<void> };
const PROFILE_KEY = 'keystone.profile';
/** A cold backend can take 20 s+ to answer; giving up at 15 s abandoned sign-ups the server went on to complete. */
const AUTH_TIMEOUT = 45_000;
const Context = createContext<Auth | null>(null);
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
  useEffect(() => { onSessionExpired(() => { disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); clearPickedFiles(); void SecureStore.deleteItemAsync(PROFILE_KEY); setUser(null); }); return () => onSessionExpired(null); }, []);
  const establish = async (res: any) => { const access = res.data.accessToken; const refresh = res.data.refreshToken; if (typeof access !== 'string' || typeof refresh !== 'string' || !res.data.user?.id) throw new ApiError('The server returned an invalid session.', 502, 'INVALID_RESPONSE'); disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); await clearTokens(); await saveTokens(access, refresh); await SecureStore.setItemAsync(PROFILE_KEY,JSON.stringify(res.data.user)); const next = res.data.user as User; return () => { setUser(next); setEventRealtimeSession(next.id, access); }; };
  return <Context.Provider value={{ user, ready, signIn: async (email, password) => establish(await api.post('/auth/login', { email, password }, { timeout: AUTH_TIMEOUT })), register: async (body) => establish(await api.post('/auth/register', { ...body, role: 'PROVIDER' }, { timeout: AUTH_TIMEOUT })), requestPasswordReset: async (email) => { await api.post('/auth/forgot-password', { email }); }, signOut: async () => { try { await api.post('/auth/logout'); } finally { disconnectEventRealtime(); disconnectConversations(); eventCache.clear(); clearPickedFiles(); await clearTokens(); await SecureStore.deleteItemAsync(PROFILE_KEY); setUser(null); } } }}>{children}</Context.Provider>;
}
export const useAuth = () => { const value = useContext(Context); if (!value) throw new Error('AuthProvider is required'); return value; };
