import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { connectNotificationLive, disconnectNotificationLive, unreadNotifications } from '@/services/notification-live';
import type { NotificationTarget } from '@/services/notification-view.mjs';
import { openNotification } from '@/services/open-notification';
import { notificationIdFromPushData, pushPlan, targetFromPushData } from '@/services/push-data.mjs';
import { askPushPermission, askedBefore, isPushRegistered, preparePushChannel, pushPermission, pushSupported, registerForPush, rememberAsked, setOpenPath } from '@/services/push';

/**
 * Connects notifications to the app. Mounted once, at the root, as in the customer app (user/src/notifications/PushBridge.tsx).
 *  - Signed in: the live notification count (services/notification-live.ts) connects; signing out closes it.
 *  - Creates the Android push channel at start.
 *  - Signed in: registers this phone with Keystone if notifications are allowed; the first time, it says why first (Keystone's own words),
 *    then Android's prompt. "Not now" is respected; the Business tab can turn them on later.
 *  - Re-registers when Firebase gives the phone a new token.
 *  - A push that arrives while the app is open refreshes the bell's count.
 *  - Turning notifications on in the phone's settings registers the phone when the app comes back.
 *  - Tapping a notification (also one that started the app) opens what it is about once the session is read, and marks it read. A tap
 *    while signed out is dropped: it belonged to the account that was signed in, not to whoever signs in next.
 *  - Keeps the screen on show, so a push about the chat already open stays quiet (services/push.ts).
 */
export function PushBridge() {
  const { user, ready } = useAuth();
  const signedIn = ready && !!user?.id;
  const pending = useRef<{ id: string | null; target: NotificationTarget } | null>(null);
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const path = usePathname();
  useEffect(() => { setOpenPath(path ?? null); }, [path]);

  // The live count, for the signed-in partner only.
  useEffect(() => {
    if (!signedIn || !user?.id) { disconnectNotificationLive(); return; }
    connectNotificationLive(user.id);
  }, [signedIn, user?.id]);

  useEffect(() => { void preparePushChannel(); }, []);

  // Register (or ask) for the signed-in account.
  useEffect(() => {
    if (!signedIn || !user?.id || !pushSupported) return;
    let live = true;
    void (async () => {
      const state = await pushPermission().catch(() => null);
      if (!state || !live) return;
      const plan = pushPlan({ platform: 'android', status: state.status, canAskAgain: state.canAskAgain, askedBefore: await askedBefore() });
      if (plan === 'register') { await registerForPush().catch(() => undefined); return; }
      if (plan !== 'ask' || !live) return;
      void rememberAsked();
      Alert.alert('Get new leads when the app is closed?', 'Keystone Partner can buzz your phone for a new lead, a quote reply, a booking or a payment, so you answer customers in time.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Turn on notifications', onPress: () => { void askPushPermission().then(next => (next.status === 'granted' ? registerForPush() : undefined)).catch(() => undefined); } },
      ]);
    })();
    const tokens = Notifications.addPushTokenListener(token => { void registerForPush(String(token.data ?? '')).catch(() => undefined); });
    // Back from the phone's settings (or from anywhere) with notifications now allowed: register, if this run has not yet.
    const foreground = AppState.addEventListener('change', state => {
      if (state !== 'active' || isPushRegistered()) return;
      void pushPermission().then(next => (next.status === 'granted' ? registerForPush() : undefined)).catch(() => undefined);
    });
    return () => { live = false; tokens.remove(); foreground.remove(); };
  }, [signedIn, user?.id]);

  // A push while the app is open: the bell's count follows at once (the live socket normally has it already).
  useEffect(() => {
    if (!pushSupported) return;
    const received = Notifications.addNotificationReceivedListener(() => { void unreadNotifications.refresh(); });
    return () => received.remove();
  }, []);

  // Open what a tapped notification is about. The web build has no notification taps (the module's methods are missing there and throw).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const data = response.notification.request.content.data;
      const tapped = { id: notificationIdFromPushData(data), target: targetFromPushData(data) };
      Notifications.clearLastNotificationResponse();
      if (signedInRef.current) go(tapped);
      // Still reading the session (the tap started the app): wait for it. Signed out: it was for the account that left, so it is dropped.
      else if (!readyRef.current) pending.current = tapped;
    };
    open(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);

  // A tap that started the app waits for sign-in to finish.
  useEffect(() => {
    if (!pending.current) return;
    // The session turned out to be over: the tap was for the account that left.
    if (ready && !user?.id) { pending.current = null; return; }
    if (!signedIn) return;
    const tapped = pending.current;
    pending.current = null;
    go(tapped);
  }, [signedIn, ready, user?.id]);

  return null;
}

function go(tapped: { id: string | null; target: NotificationTarget }) {
  void openNotification({ ...tapped, fromPush: true, fallback: () => router.push('/notifications' as never) });
}
