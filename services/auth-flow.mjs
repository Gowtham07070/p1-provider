/**
 * What the sign-up, sign-in and e-mail code screens do with each answer from Keystone (XAPP-0010). Plain JavaScript so every decision can be
 * unit tested against sample responses; the screens only show what these functions return.
 *
 * `error` everywhere is what a failed request threw: normally an ApiError ({ status, reason, message, context, retryAfterSeconds }), or
 * anything else (a network failure, a bug), which is treated as "no answer".
 */
import { TOO_MANY, isRouteThrottle, tooManyMessage } from './api-error.mjs';

export const GENERIC_SIGN_UP = 'We couldn’t create your partner account. Check your connection and try again.';
export const GENERIC_SIGN_IN = 'Something went wrong. Check your details or connection and try again.';
export const GENERIC_VERIFY = 'We couldn’t verify your email. Check your connection and try again.';
export const RESEND_FAILED = 'We couldn’t send a new code right now. Try again in a few minutes.';
export const ACCOUNT_EXISTS = 'An account already uses this email or mobile number.';
export const WRONG_CODE = 'That code is wrong or has expired. Check it, or send a new code.';
export const PASSWORD_NOT_KEPT = 'Your account is ready. Your sign-up password wasn’t kept, so set one with Forgot password on the sign-in screen.';
/** Keystone's gap between two e-mailed codes, used when it does not say. */
export const RESEND_SECONDS = 60;
/** A sign-up ticket lasts 24 hours; after that the code step is not offered again from the welcome screen. */
export const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const text = value => String(value ?? '').trim();
/** Server messages read as sentences: "Invalid email or password" → "Invalid email or password." */
export const sentence = value => { const s = text(value); return !s || /[.!?…]$/.test(s) ? s : `${s}.`; };
const statusOf = error => (typeof error?.status === 'number' ? error.status : 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------------ rate limits

export { TOO_MANY, THROTTLER_TEXT, isRouteThrottle, parseRetryAfter, tooManyMessage } from './api-error.mjs';

/** Any 429, in words: the throttle's line, or what the handler said (for example the resend cooldown). */
const tooManyText = error => (isRouteThrottle(statusOf(error), error?.message) ? tooManyMessage(error?.retryAfterSeconds) : sentence(error?.message) || TOO_MANY);

// ------------------------------------------------------------------ sign-up

/** The sign-up answer, checked: `{ email, expiresInMinutes, emailSent, signUpTicket }`, or null when it is not one. */
export function signUpResponse(data) {
  if (data?.verificationRequired !== true || typeof data.email !== 'string' || !text(data.email)) return null;
  const minutes = Number(data.expiresInMinutes);
  return {
    email: text(data.email).toLowerCase(),
    expiresInMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    // Older backends did not say; they always sent the code.
    emailSent: data.emailSent !== false,
    signUpTicket: typeof data.signUpTicket === 'string' && data.signUpTicket ? data.signUpTicket : null,
  };
}

/** What the sign-up overlay says once the account exists. */
export function signUpHeadline(result) {
  return result?.emailSent === false
    ? { title: 'Account created', sub: 'We couldn’t send your code just now. Ask for a new one on the next screen.' }
    : { title: 'Check your email', sub: `We sent a 6-digit code to ${text(result?.email) || 'your email'}.` };
}

/**
 * A failed sign-up, in words. `actions` lists the ways forward to offer beside the message: an account that already exists can sign in, or
 * reset its password (which also finishes an unverified sign-up).
 */
export function signUpFailure(error) {
  const status = statusOf(error);
  if (status === 409) return { message: ACCOUNT_EXISTS, actions: ['signin', 'forgot'] };
  if (status === 429) return { message: tooManyText(error), actions: [] };
  if ((status === 400 || status === 422) && text(error?.message)) return { message: sentence(error.message), actions: [] };
  return { message: GENERIC_SIGN_UP, actions: [] };
}

// ------------------------------------------------------------------ sign-in

/**
 * A failed sign-in. A correct password on an account still waiting for its code (403 EMAIL_NOT_VERIFIED) goes to the code step, with the
 * ticket that keeps the password and whether Keystone has just sent a code. A wrong password (401) says only what Keystone says.
 */
export function signInFailure(error, typedEmail = '') {
  const status = statusOf(error);
  if (status === 403 && error?.reason === 'EMAIL_NOT_VERIFIED') {
    const context = error.context && typeof error.context === 'object' ? error.context : {};
    const email = text(context.email || typedEmail).toLowerCase();
    return {
      kind: 'verify', message: sentence(error.message) || 'Verify your email to finish creating your account.',
      pending: { email, signUpTicket: typeof context.signUpTicket === 'string' && context.signUpTicket ? context.signUpTicket : null, codeSent: context.codeSent === true, expiresInMinutes: null },
    };
  }
  if (status === 429) return { kind: 'error', message: tooManyText(error) };
  if (status === 401) return { kind: 'error', message: sentence(error?.message) || 'Invalid email or password.' };
  if (status >= 400 && status < 500 && text(error?.message)) return { kind: 'error', message: sentence(error.message) };
  return { kind: 'error', message: GENERIC_SIGN_IN };
}

// ------------------------------------------------------------------ the pending sign-up kept on the phone

/** The record kept in SecureStore while a sign-up waits for its code: enough to come back to the code step after a restart. */
export function makePending({ email, signUpTicket = null, codeSent = true, expiresInMinutes = null }, now = Date.now()) {
  return { email: text(email).toLowerCase(), signUpTicket: signUpTicket || null, sentAt: now, codeSent: codeSent === true, expiresInMinutes: expiresInMinutes ?? null };
}

/** The stored record, checked; null for anything that is not one. */
export function parsePending(raw) {
  let value = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return null; } }
  if (!value || typeof value !== 'object' || typeof value.email !== 'string' || !text(value.email) || !Number.isFinite(value.sentAt)) return null;
  const minutes = Number(value.expiresInMinutes);
  return {
    email: text(value.email).toLowerCase(), signUpTicket: typeof value.signUpTicket === 'string' && value.signUpTicket ? value.signUpTicket : null,
    sentAt: value.sentAt, codeSent: value.codeSent === true, expiresInMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
  };
}

/** Under 24 hours old (and not from the future). */
export const pendingIsFresh = (record, now = Date.now()) => !!record && record.sentAt <= now + 60_000 && now - record.sentAt < PENDING_MAX_AGE_MS;

/** The fresh record for this e-mail, or null. */
export const pendingFor = (record, email, now = Date.now()) => (pendingIsFresh(record, now) && record.email === text(email).toLowerCase() ? record : null);

/** The ticket to send with the code: the one held for this e-mail, if any. */
export const ticketFor = (record, email, now = Date.now()) => pendingFor(record, email, now)?.signUpTicket ?? undefined;

// ------------------------------------------------------------------ the code step

/**
 * Seconds before "Send a new code" can be tapped when the code step opens. Nothing was sent (emailSent / codeSent false), or nothing is known:
 * at once. A code was just sent: the rest of Keystone's gap.
 */
export function initialCooldown(record, now = Date.now(), resendSeconds = RESEND_SECONDS) {
  if (!record || record.codeSent !== true) return 0;
  const left = Math.ceil(resendSeconds - (now - record.sentAt) / 1000);
  return Math.max(0, Math.min(resendSeconds, left));
}

export const expiryText = minutes => `The code expires in ${plural(Math.max(1, Math.ceil(minutes)), 'minute')}.`;

/** The line shown when the code step opens, or null. */
export function codeStepIntro(record, now = Date.now()) {
  if (!record) return null;
  if (record.codeSent !== true) return { text: 'We couldn’t send your code just now. Tap Send a new code.', tone: 'info' };
  if (record.expiresInMinutes) {
    const left = record.expiresInMinutes - (now - record.sentAt) / 60_000;
    return left > 0 ? { text: expiryText(left), tone: 'info' } : { text: 'Your code has expired. Tap Send a new code.', tone: 'info' };
  }
  return { text: 'We’ve sent you a new code. Check your inbox and spam folder.', tone: 'info' };
}

/** The subtitle under "Verify your email". */
export function codeStepSubtitle(email, record) {
  const who = text(email);
  if (record && record.codeSent !== true) return who ? `Ask for a code for ${who}, then enter it here.` : 'Ask for a code, then enter it here.';
  return who ? `Enter the 6-digit code we sent to ${who}.` : 'Enter the 6-digit code we sent to your email.';
}

/** Why Verify cannot be sent now, or null. A resend in flight voids the code being typed, so Verify waits for it. */
export function verifyBlock({ email, code, sending, length = 6 }) {
  if (sending) return { silent: true, message: '' };
  if (!/^\S+@\S+\.\S+$/.test(text(email))) return { silent: false, message: 'Go back and enter your email again.' };
  if (String(code ?? '').length !== length) return { silent: false, message: `Enter the ${length}-digit code we sent you.` };
  return null;
}

/** A failed verify: a wrong or expired code is cleared so the next one can be typed straight away. */
export function verifyFailure(error) {
  const status = statusOf(error);
  if (status === 401) return { message: WRONG_CODE, clearCode: true };
  if (status === 429) return { message: tooManyText(error), clearCode: false };
  if (status >= 400 && status < 500 && text(error?.message)) return { message: sentence(error.message), clearCode: false };
  return { message: GENERIC_VERIFY, clearCode: false };
}

/** The notice to show after a verify that activated the account without the sign-up password, or null. */
export const verifyNotice = data => (data?.passwordSetupRequired === true ? PASSWORD_NOT_KEPT : null);

/** After a new code was sent. */
export const resentMessage = expiresInMinutes => (expiresInMinutes
  ? `We’ve sent a new code. ${expiryText(expiresInMinutes)}`
  : 'We’ve sent a new code. Check your inbox and spam folder.');

/** A refused resend: what to say, and how long to wait before the next try (0: at once). */
export function resendFailure(error, resendSeconds = RESEND_SECONDS) {
  const status = statusOf(error);
  if (status === 429) {
    const retry = Number(error?.retryAfterSeconds);
    return { message: tooManyText(error), cooldown: Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : resendSeconds };
  }
  if (status >= 400 && status < 500 && text(error?.message)) return { message: sentence(error.message), cooldown: 0 };
  return { message: RESEND_FAILED, cooldown: 0 };
}

// ------------------------------------------------------------------ the overlay while a form is sent

/** Title and line of the sign-in / sign-up / code overlay. `headline` (from the task's answer) replaces the success words. */
export function authStageCopy(stage) {
  const mode = stage?.mode ?? 'signin';
  const state = stage?.state ?? 'working';
  if (state === 'success' && stage?.headline?.title) return { title: stage.headline.title, sub: stage.headline.sub ?? '' };
  if (mode === 'verify') {
    if (state === 'failure') return { title: 'Code not accepted', sub: 'Returning to your code…' };
    if (state === 'success') return { title: 'Welcome to Keystone Partner', sub: 'Let’s set up your business.' };
    return { title: 'Checking your code', sub: 'Confirming your email…' };
  }
  if (mode === 'join') {
    if (state === 'failure') return { title: 'Unable to create partner account', sub: 'Returning to your form…' };
    if (state === 'success') return { title: 'Check your email', sub: 'We sent you a 6-digit code.' };
    return { title: 'Creating your partner account', sub: 'Preparing your business setup…' };
  }
  if (state === 'failure') return { title: 'Sign-in unsuccessful', sub: 'Returning to your form…' };
  if (state === 'success') return { title: 'Welcome back', sub: 'You’re securely signed in.' };
  return { title: 'Signing you in', sub: 'Connecting securely to Keystone Partner…' };
}
