/**
 * Change requests for a verified partner (XAPP-0009): a business-name change and a settlement-bank change are asked for, and Keystone's team decides.
 * Plain JavaScript so the rules and wording can be unit tested. The patterns match what Keystone accepts.
 */

export const NAME_MIN = 2;
export const NAME_MAX = 120;
export const REASON_MAX = 500;
export const ACCOUNT_MIN = 9;
export const ACCOUNT_MAX = 18;
export const BENEFICIARY_MAX = 100;

const text = value => String(value ?? '').trim();
export const tidyAccountNumber = value => String(value ?? '').replace(/\D/g, '').slice(0, ACCOUNT_MAX);
export const tidyIfsc = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);

/** What is wrong with a new business name, or nothing. `current` is the name Keystone holds today. */
export function businessNameProblem(name, current = '') {
  const value = text(name);
  if (value.length < NAME_MIN || value.length > NAME_MAX) return `Enter a name between ${NAME_MIN} and ${NAME_MAX} characters.`;
  if (current && value === text(current)) return 'That is already your business name.';
  return null;
}

/** The reason is optional; when it is written it must fit. */
export function reasonProblem(reason) {
  return text(reason).length > REASON_MAX ? `Keep the reason to ${REASON_MAX} characters or fewer.` : null;
}

/** Per-field problems for the bank-change form. The account number is checked here and never kept outside the form. */
export function bankChangeProblems(form) {
  const problems = {};
  const beneficiary = text(form.beneficiaryName);
  if (beneficiary.length < 2 || beneficiary.length > BENEFICIARY_MAX) problems.beneficiaryName = 'Enter the account holder’s name, as the bank shows it.';
  const account = String(form.accountNumber ?? '');
  if (!new RegExp(`^\\d{${ACCOUNT_MIN},${ACCOUNT_MAX}}$`).test(account)) problems.accountNumber = `Enter the account number (${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits).`;
  else if (account !== String(form.accountNumberAgain ?? '')) problems.accountNumberAgain = 'The account numbers do not match.';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(form.ifsc ?? ''))) problems.ifsc = 'Enter a valid IFSC, like HDFC0001234.';
  const reason = reasonProblem(form.reason);
  if (reason) problems.reason = reason;
  return problems;
}

/** The body the bank-change endpoint takes. The reason is left out when empty. */
export function bankChangeBody(form) {
  const body = { accountNumber: String(form.accountNumber), ifsc: text(form.ifsc), beneficiaryName: text(form.beneficiaryName) };
  if (text(form.reason)) body.reason = text(form.reason);
  return body;
}

/** The body the business-name endpoint takes. The reason is left out when empty. */
export function businessNameBody(name, reason) {
  const body = { newBusinessName: text(name) };
  if (text(reason)) body.reason = text(reason);
  return body;
}

export const CHANGE_TYPE_LABEL = Object.freeze({ BUSINESS_NAME: 'Business name', BANK_ACCOUNT: 'Bank account' });

/** Short status for a request, with the tone to colour it. */
export function changeStatusView(request) {
  switch (request?.status) {
    case 'PENDING': return { label: 'Waiting for our team', tone: 'warn' };
    case 'APPLIED': return { label: 'Approved', tone: 'ok' };
    case 'REJECTED': return { label: 'Not approved', tone: 'bad' };
    case 'CANCELLED': return { label: 'Cancelled', tone: 'brand' };
    default: return { label: 'Unknown', tone: 'brand' };
  }
}

/** One line naming what was asked for: the new name, or the masked bank as Keystone returns it. */
export function changeRequestTitle(request) {
  if (request?.type === 'BUSINESS_NAME') return `Change name to ${text(request.newBusinessName) || 'a new name'}`;
  const masked = request?.maskedBank;
  if (masked?.maskedAccount) return `Pay to ${masked.maskedAccount}${masked.bankCode ? ` · ${masked.bankCode}` : ''}`;
  return 'Change bank account';
}

/**
 * The extra line under a request, if there is one: the team's note for a rejected request; while it is pending, whether it is being applied right
 * now, or why an approval could not be applied (Razorpay refused the details: cancel and send corrected ones; anything else: the team retries).
 */
export function changeRequestNote(request) {
  if (request?.status === 'REJECTED' && text(request.decisionNote)) return `Not approved: ${text(request.decisionNote)}`;
  if (request?.status !== 'PENDING') return null;
  if (request.applying === true) return 'Being applied now.';
  if (request.applyFailureKind === 'REJECTED') return 'Razorpay didn’t accept these bank details. Cancel this request and send corrected details.';
  if (request.applyFailureKind === 'RETRYABLE' || request.applyFailure) return 'Not applied yet, our team will retry.';
  return null;
}

/** A pending request can be cancelled, except while an approval is being applied (Keystone answers CHANGE_IN_PROGRESS then). */
export const canCancelChange = request => request?.status === 'PENDING' && request.applying !== true;

/** The bank change still waiting for a decision, if there is one: shown in place of a new bank form. */
export const pendingBankRequest = rows => (Array.isArray(rows) ? rows.find(row => row?.type === 'BANK_ACCOUNT' && row.status === 'PENDING') ?? null : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/**
 * "Sun 15 Mar" for the moment a request was made, in the phone's own time zone. Keystone sends an instant (UTC); reading its first ten characters
 * as a calendar day would put a request made 00:00–05:29 IST on the day before.
 */
export function requestDate(value) {
  const at = typeof value === 'string' || typeof value === 'number' ? new Date(value) : value instanceof Date ? value : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  return `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/**
 * What the Requests list shows when it did not load: nothing at all when the endpoint is not there or not for this account (404/403) or nothing had
 * been shown yet (a partner with no requests never sees an error about them); otherwise a short line with a retry.
 */
export function changeListError(error, shownBefore) {
  const status = typeof error?.status === 'number' ? error.status : 0;
  if (status === 404 || status === 403 || !shownBefore) return null;
  return { message: 'Your requests didn’t refresh.', retry: true };
}

/** The confirmation before a bank change is sent, naming the account it asks for. */
export function bankConfirmText(form) {
  const account = String(form?.accountNumber ?? '');
  return `Payouts will move to the account ending ${account.slice(-4)} (${text(form?.ifsc)}) once our team approves it. Until then, they stay on your current account.`;
}

const REASON_MESSAGES = Object.freeze({
  NOT_VERIFIED: 'Your name is not locked yet, so you can change it on your profile directly.',
  NO_CHANGE: 'That is already your business name.',
  CHANGE_ALREADY_PENDING: 'You already have a request of this kind waiting for a decision.',
  PAYMENT_ACCOUNT_NOT_CREATED: 'Set up your payment account first. After that you can request a change of bank.',
  PAYMENT_ACCOUNT_NOT_ACTIVE: 'You can ask to change your bank once Razorpay has finished checking.',
  CHANGE_IN_PROGRESS: 'This request is being applied right now. Check again in a minute.',
  CHANGE_ENCRYPTION_NOT_CONFIGURED: 'Bank changes aren’t available yet. Try again later.',
  NOT_PENDING: 'This request has already been decided.',
});

/**
 * The words to show for a failed change request. Keystone's reason is matched first; otherwise its own message is used, and a
 * generic line when there is none.
 */
export function changeRequestErrorMessage(error, fallback = 'We couldn’t send your request. Check your connection and try again.') {
  const reason = error?.reason;
  if (reason && REASON_MESSAGES[reason]) return REASON_MESSAGES[reason];
  const message = text(error?.message);
  return message && error?.status >= 400 && error?.status < 500 ? (/[.!?…]$/.test(message) ? message : `${message}.`) : fallback;
}
