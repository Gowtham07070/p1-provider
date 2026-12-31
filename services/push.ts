import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Linking, Platform } from 'react-native';
import { api } from './api';
import { aboutChatAt, pushTag } from './push-data.mjs';

/**
 * Push notifications (Firebase Cloud Messaging, sent by Keystone's backend), so the phone buzzes about a new lead, a quote reply, a booking
 * or a payment when the app is closed. The same design as the customer app (user/src/notifications/push.ts).
 *
 * Android only for now: the backend sends through Firebase, which reaches iPhones only once an Apple push key is added to the Firebase project.
 * It also needs Firebase's file for this app (google-services.json for com.keystone.events.provider) at the project root; without it the
 * build works the same, just without push (registerForPush answers 'unavailable').
 */

/** The Android channel every Keystone push uses (the backend names it). It is what makes a push pop up and vibrate when the app is closed. */
export const PUSH_CHANNEL = 'updates';
const ASKED_KEY = 'keystone.partner.pushAsked';
/** The partner app is in English: Keystone writes this phone's pushes in it. */
const LANGUAGE = 'en';

// Expo Go has no push on Android since SDK 53 (expo-notifications throws as soon as a push token listener is added), so push is skipped there;
// the app still works in Expo Go, just without push. Development and release builds have it.
export const pushSupported = Platform.OS === 'android' && !isRunningInExpoGo();

// The screen on show (PushBridge keeps it current), so a message push for the chat already open on screen stays quiet.
let openPath: string | null = null;
export const setOpenPath = (path: string | null) => { openPath = path; };
/** Whether a push is about the chat open on screen right now (its messages are arriving there already, and it reads them). */
export const aboutOpenChat = (data: unknown) => aboutChatAt(data, openPath);

// A push that arrives while the app is open still shows: the partner app has no live banner of its own, so this is how a new lead or a
// message is noticed on another screen. The bell's count updates at the same moment (services/notification-live.ts). Not for the chat
// already open on screen: its message shows there.
if (pushSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async notification => {
      const quiet = aboutOpenChat(notification.request.content.data);
      return { shouldShowBanner: !quiet, shouldShowList: !quiet, shouldPlaySound: !quiet, shouldSetBadge: false };
    },
  });
}

/**
 * Creates the channel. Android fixes a channel's importance and vibration when it is first created (the person can change them later in
 * system settings), so it is made once, as the app starts, before any push needs it.
 */
export async function preparePushChannel() {
  if (!pushSupported) return;
  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL, {
    name: 'Leads, bookings and messages',
    description: 'New leads, quote replies, booking changes, payments and messages.',
    importance: Notifications.AndroidImportance.HIGH,
    enableVibrate: true,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#147A7E',
    // The lock screen shows that something arrived, not the details.
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    showBadge: true,
    sound: 'default',
  }).catch(() => undefined);
}

export type PushState = { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean };

export async function pushPermission(): Promise<PushState> {
  const result = await Notifications.getPermissionsAsync();
  return { status: result.status as PushState['status'], canAskAgain: result.canAskAgain };
}

/** Shows Android's permission prompt (Android 13 and later; earlier versions allow notifications already). Remembers that it asked. */
export async function askPushPermission(): Promise<PushState> {
  await rememberAsked();
  const result = await Notifications.requestPermissionsAsync();
  return { status: result.status as PushState['status'], canAskAgain: result.canAskAgain };
}

export const askedBefore = async () => (await SecureStore.getItemAsync(ASKED_KEY).catch(() => null)) === '1';
export const rememberAsked = () => SecureStore.setItemAsync(ASKED_KEY, '1').catch(() => undefined);

/** Where to turn notifications back on once the partner said no to the prompt. */
export const openPushSettings = () => Linking.openSettings();

// The token this phone gave the backend for the signed-in account, so signing out can take it back; and one being sent right now.
let registered: string | null = null;
let sending: { token: string; done: Promise<'registered' | 'no-permission' | 'unavailable'> } | null = null;
/** Whether this phone is registered for the signed-in account in this run. */
export const isPushRegistered = () => registered !== null;

/**
 * Gives the backend this phone's push token for the signed-in account: the native Firebase token (Keystone sends through Firebase directly,
 * so an Expo push token would be refused and the phone quietly dropped). 'unavailable' when the build has no Firebase file or Google Play
 * services are missing; the app works the same, just without push.
 */
export async function registerForPush(token?: string): Promise<'registered' | 'no-permission' | 'unavailable'> {
  if (!pushSupported) return 'unavailable';
  if ((await Notifications.getPermissionsAsync()).status !== 'granted') return 'no-permission';
  let value = token;
  if (!value) {
    try { value = String((await Notifications.getDevicePushTokenAsync()).data ?? ''); }
    catch { return 'unavailable'; }
  }
  if (!value || value.length < 16) return 'unavailable';
  // Asking for the token also announces it to the token listener: the same token is sent once, not twice (each counts against Keystone's limit).
  if (value === registered) return 'registered';
  if (sending?.token === value) return sending.done;
  const sent: string = value;
  const done = api.post('/notifications/devices', { token: sent, platform: 'ANDROID', appVersion: Constants.expoConfig?.version?.slice(0, 40), language: LANGUAGE })
    .then(() => { registered = sent; return 'registered' as const; })
    .finally(() => { if (sending?.token === sent) sending = null; });
  sending = { token: sent, done };
  return done;
}

/**
 * This phone stops being reachable for the account that was signed in: Firebase forgets its token (Keystone's next push to it fails and
 * drops it), and Keystone's notifications leave the shade. Covers a session that ended without a sign-out reaching Keystone (expired, ended
 * elsewhere, or signed out offline). The next sign-in gets a new token.
 */
function endPushOnThisPhone() {
  if (!pushSupported) return;
  void Notifications.unregisterForNotificationsAsync().catch(() => undefined);
  void Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

/** Signing out: this phone stops getting this account's pushes. Never holds sign-out up for long. */
export async function unregisterFromPush() {
  const token = registered;
  registered = null; sending = null;
  if (token) {
    await Promise.race([
      api.post('/notifications/devices/remove', { token }).catch(() => undefined),
      new Promise(resolve => setTimeout(resolve, 2500)),
    ]);
  }
  // Also when that did not reach Keystone (offline): the phone's token goes, so it cannot keep getting this account's pushes.
  endPushOnThisPhone();
}

/** The session ended on its own (signed in elsewhere, expired): Keystone cannot be told, so the phone's token goes instead. */
export const forgetPushRegistration = () => { registered = null; sending = null; endPushOnThisPhone(); };

/** A notification read in the app: its banner in the notification shade goes too (Keystone tags each push with the notification's id). */
export async function dismissPushFor(notificationId: string) {
  if (!pushSupported || !notificationId) return;
  const shown = await Notifications.getPresentedNotificationsAsync().catch(() => []);
  await Promise.all(shown
    .filter(item => (item.request.content.data as { notificationId?: unknown } | undefined)?.notificationId === notificationId
      // A push that arrived while the app was closed was drawn by Firebase: its data is not kept, but its tag (Keystone sets it to the
      // notification's id) is in the identifier, "expo-notifications://foreign_notifications?tag=<id>&id=0".
      || pushTag(item.request.identifier) === notificationId)
    .map(item => Notifications.dismissNotificationAsync(item.request.identifier).catch(() => undefined)));
}

/** Everything was marked read: the shade is cleared of Keystone's notifications. */
export async function dismissAllPushes() {
  if (!pushSupported) return;
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

