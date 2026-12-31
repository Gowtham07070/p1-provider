// What a tapped push notification carries, kept apart from React so tests can run it directly (the same as the customer app's
// user/src/notifications/push-data.mjs).
// Keystone's backend sends Firebase "data" with string values only: notificationId, category, priority, and target (a JSON string such as
// '{"screen":"BOOKING","params":{"bookingId":"…"}}'). Android hands these back as the notification's data when it is tapped.

/** The notification's target ({ screen, params }), or null when it has none or it does not parse. */
export function targetFromPushData(data) {
  const raw = data && typeof data === 'object' ? data.target : null;
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || typeof value.screen !== 'string') return null;
  const params = value.params && typeof value.params === 'object' ? Object.fromEntries(Object.entries(value.params).filter(([, v]) => typeof v === 'string')) : {};
  return { screen: value.screen, params };
}

/** Keystone's id for the notification (to mark it read when opened), or null. */
export function notificationIdFromPushData(data) {
  const id = data && typeof data === 'object' ? data.notificationId : null;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/** What the app does about push for the signed-in person, from the phone's permission state and whether it asked before. */
export function pushPlan({ platform, status, canAskAgain, askedBefore }) {
  if (platform !== 'android') return 'unsupported';
  if (status === 'granted') return 'register';
  if (status === 'undetermined' && !askedBefore) return 'ask';
  return canAskAgain && status !== 'denied' ? 'ask-later' : 'off';
}

/** Whether a push is about the chat open at `path` (the screen on show), e.g. "/conversations/<id>". */
export function aboutChatAt(data, path) {
  const target = targetFromPushData(data);
  const id = target?.screen === 'CONVERSATION' ? target.params.conversationId : null;
  return typeof id === 'string' && !!id && typeof path === 'string' && path === `/conversations/${id}`;
}

/**
 * The tag of a notification Firebase drew while the app was closed, from its identifier ("expo-notifications://foreign_notifications?
 * tag=<id>&id=0"); Keystone sets the tag to the notification's id. Null for one the app showed itself.
 */
export function pushTag(identifier) {
  const match = /[?&]tag=([^&]+)/.exec(typeof identifier === 'string' ? identifier : '');
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}
