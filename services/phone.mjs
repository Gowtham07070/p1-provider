/**
 * The partner's phone number and whether it is confirmed. Until SMS codes are live (DLT registration), Keystone's team confirms a partner's number
 * by calling it, and a partner cannot be approved before that. Plain JavaScript so every decision can be unit tested against sample responses.
 */

const text = value => String(value ?? '').trim();
const sentence = value => { const s = text(value); return !s || /[.!?…]$/.test(s) ? s : `${s}.`; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The ten-digit national number for an Indian mobile in any common written form ("+91 98123-45670", "09812345670"), or null. Mirrors Keystone. */
export function tenDigitMobile(value) {
  const compact = String(value ?? '').replace(/[\s\-().]/g, '');
  const match = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(compact);
  return match ? match[1] : null;
}

/** "+91 98123 45670" for an Indian mobile; anything else as it is. */
export function displayPhone(phone) {
  const digits = tenDigitMobile(phone);
  return digits ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : text(phone);
}

/** What is wrong with a typed new number, or null. The number is sent as typed: Keystone stores the ten digits. */
export const newPhoneProblem = value => (tenDigitMobile(value) ? null : 'Enter a 10-digit Indian mobile number.');

/**
 * How the number reads on the Business tab. `action` is 'confirm' when the partner can confirm it themselves (SMS is available), otherwise null.
 * Null when there is nothing to show (status not loaded).
 */
export function phoneStatusView(status) {
  if (!status || typeof status !== 'object') return null;
  const phone = text(status.phone);
  if (!phone) return { title: 'No phone number', sub: 'Add the number customers can reach you on.', tag: 'Missing', tone: 'warn', action: null };
  if (status.phoneVerifiedAt) {
    const how = status.phoneVerifiedVia === 'SMS' ? 'Confirmed by SMS code' : status.phoneVerifiedVia === 'STAFF' ? 'Confirmed by our team on a call' : 'Confirmed';
    return { title: displayPhone(phone), sub: how, tag: 'Confirmed', tone: 'ok', action: null };
  }
  if (status.smsAvailable === true) return { title: displayPhone(phone), sub: 'Not confirmed yet. Confirm it with a code we text you.', tag: 'Not confirmed', tone: 'warn', action: 'confirm' };
  return { title: displayPhone(phone), sub: 'Not confirmed yet — our team will call you to confirm it.', tag: 'Not confirmed', tone: 'warn', action: null };
}

/** A code was sent: `{ masked, expiresInMinutes, resendAfterSeconds }`, or null when the answer is not one. */
export function codeSentView(data) {
  if (data?.codeSent !== true) return null;
  const expires = Number(data.expiresInMinutes);
  const resend = Number(data.resendAfterSeconds);
  return {
    masked: text(data.phone) || 'your phone',
    expiresInMinutes: Number.isFinite(expires) && expires > 0 ? expires : null,
    resendAfterSeconds: Number.isFinite(resend) && resend > 0 ? Math.ceil(resend) : 60,
  };
}

/**
 * What a change of number led to: a code sent to the new number (enter it to finish), or the number changed at once while SMS is off (it then
 * waits for our team to confirm it). Null when the answer is neither.
 */
export function phoneChangeResult(data) {
  if (data?.changed === true) return { step: 'done', phone: text(data.phone), confirmed: !!data.phoneVerifiedAt, via: data.phoneVerifiedVia ?? null };
  const sent = codeSentView(data);
  return sent ? { step: 'code', ...sent } : null;
}

/** The line after a change of number. */
export const phoneChangedText = result => (result?.confirmed
  ? `Your number is now ${displayPhone(result.phone)}, and it is confirmed.`
  : `Your number is now ${displayPhone(result?.phone)}. It isn’t confirmed yet — our team will call you on it to confirm it.`);

/** "We sent a code to ••••••3210. The code expires in 10 minutes." */
export const codeSentText = sent => `We sent a 6-digit code to ${sent?.masked ?? 'your phone'}.${sent?.expiresInMinutes ? ` The code expires in ${plural(Math.ceil(sent.expiresInMinutes), 'minute')}.` : ''}`;

const REASONS = Object.freeze({
  WRONG_PASSWORD: 'That password is not right.',
  NO_CHANGE: 'That is already your phone number.',
  PHONE_IN_USE: 'This number is already on another Keystone account. Contact support if it is yours.',
  NO_PHONE: 'Add a phone number to your account first.',
  SMS_NOT_CONFIGURED: 'Codes by SMS aren’t available yet. Our team will call you to confirm your number.',
});

/** A failed phone request, in words. `error` is what it threw (an ApiError, or anything else). */
export function phoneErrorMessage(error, fallback = 'That didn’t go through. Check your connection and try again.') {
  const reason = error?.reason;
  if (reason && REASONS[reason]) return REASONS[reason];
  const status = typeof error?.status === 'number' ? error.status : 0;
  if (status === 401) return 'That code is wrong or has expired. Check it, or ask for a new code.';
  if (status === 429) return sentence(error?.message) || 'Too many attempts. Wait a few minutes and try again.';
  if (status === 400 && text(error?.message)) return sentence(error.message);
  if (status === 503) return REASONS.SMS_NOT_CONFIGURED;
  return fallback;
}
