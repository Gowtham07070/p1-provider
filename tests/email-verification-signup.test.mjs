import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { apiErrorFields, parseRetryAfter, tooManyMessage } from '../services/api-error.mjs';
import {
  ACCOUNT_EXISTS, GENERIC_SIGN_IN, GENERIC_SIGN_UP, GENERIC_VERIFY, PASSWORD_NOT_KEPT, RESEND_FAILED, TOO_MANY, WRONG_CODE,
  authStageCopy, codeStepIntro, codeStepSubtitle, initialCooldown, makePending, parsePending, pendingFor, pendingIsFresh, resendFailure, resentMessage,
  signInFailure, signUpFailure, signUpHeadline, signUpResponse, ticketFor, verifyBlock, verifyFailure, verifyNotice,
} from '../services/auth-flow.mjs';

/**
 * Sample answers shaped as keystone-backend sends them (src/common/filters/http-exception.filter.ts and src/services/auth/mongo-auth.service.ts),
 * turned into the error the app throws exactly as services/api.ts does: { status, ...apiErrorFields(status, body, Retry-After) }.
 */
const failed = (status, body, retryAfter) => ({ status, ...apiErrorFields(status, { statusCode: status, requestId: 'req-1', details: [], ...body }, retryAfter, `Request failed with status code ${status}`) });
const T0 = Date.UTC(2026, 11, 25, 6, 0, 0);
const TICKET = 'eyJhbGciOiJIUzI1NiJ9.sign-up.ticket';

const conflict = () => failed(409, { code: 'CONFLICT', message: 'A user with this email or phone already exists' });
const notVerified = codeSent => failed(403, {
  code: 'FORBIDDEN', reason: 'EMAIL_NOT_VERIFIED',
  message: codeSent ? 'Verify your email to finish creating your account. We sent you a new code.' : 'Verify your email to finish creating your account. Ask for a new code.',
  context: { email: 'asha@lotus.in', codeSent, signUpTicket: TICKET },
});
const wrongPassword = () => failed(401, { code: 'UNAUTHORIZED', message: 'Invalid email or password' });
const throttled = retryAfter => failed(429, { code: 'RATE_LIMIT_EXCEEDED', message: 'ThrottlerException: Too Many Requests' }, retryAfter);
const unavailable = () => failed(503, { code: 'SERVICE_UNAVAILABLE', message: 'Service Unavailable' });

test('sign-up 201: the account waits for its code, with the ticket kept and the resend held for 60 s', () => {
  const result = signUpResponse({ verificationRequired: true, email: 'Asha@Lotus.in', expiresInMinutes: 5, emailSent: true, signUpTicket: TICKET });
  assert.deepEqual(result, { email: 'asha@lotus.in', expiresInMinutes: 5, emailSent: true, signUpTicket: TICKET });
  assert.deepEqual(signUpHeadline(result), { title: 'Check your email', sub: 'We sent a 6-digit code to asha@lotus.in.' });
  const record = makePending({ email: result.email, signUpTicket: result.signUpTicket, codeSent: result.emailSent, expiresInMinutes: result.expiresInMinutes }, T0);
  assert.equal(initialCooldown(record, T0), 60);
  assert.equal(initialCooldown(record, T0 + 45_000), 15);
  assert.equal(initialCooldown(record, T0 + 90_000), 0);
  assert.deepEqual(codeStepIntro(record, T0), { text: 'The code expires in 5 minutes.', tone: 'info' });
  assert.deepEqual(codeStepIntro(record, T0 + 4 * 60_000 + 10_000), { text: 'The code expires in 1 minute.', tone: 'info' });
  assert.match(codeStepIntro(record, T0 + 6 * 60_000).text, /expired/);
  assert.equal(codeStepSubtitle('asha@lotus.in', record), 'Enter the 6-digit code we sent to asha@lotus.in.');
});

test('sign-up with emailSent false: the account exists and a new code can be asked for at once', () => {
  const result = signUpResponse({ verificationRequired: true, email: 'asha@lotus.in', expiresInMinutes: 5, emailSent: false, signUpTicket: TICKET });
  assert.equal(result.emailSent, false);
  assert.equal(signUpHeadline(result).title, 'Account created');
  const record = makePending({ email: result.email, signUpTicket: result.signUpTicket, codeSent: result.emailSent }, T0);
  assert.equal(initialCooldown(record, T0), 0);
  assert.match(codeStepIntro(record, T0).text, /couldn’t send your code/);
  assert.equal(codeStepSubtitle('asha@lotus.in', record), 'Ask for a code for asha@lotus.in, then enter it here.');
});

test('a sign-up answer that is not one is refused, and an older backend without emailSent counts as sent', () => {
  assert.equal(signUpResponse({ accessToken: 'x', refreshToken: 'y', user: {} }), null);
  assert.equal(signUpResponse({ verificationRequired: true }), null);
  assert.deepEqual(signUpResponse({ verificationRequired: true, email: 'a@b.in' }), { email: 'a@b.in', expiresInMinutes: null, emailSent: true, signUpTicket: null });
});

test('sign-up 409: says an account already uses the email or number, and offers Sign in and Forgot password (not “This item changed”)', () => {
  const failure = signUpFailure(conflict());
  assert.equal(failure.message, ACCOUNT_EXISTS);
  assert.deepEqual(failure.actions, ['signin', 'forgot']);
  assert.doesNotMatch(failure.message, /item changed/);
});

test('sign-up 400 shows Keystone’s field message; 503 and no answer show the generic line', () => {
  const invalid = failed(400, { code: 'VALIDATION_ERROR', message: ['password must be longer than or equal to 8 characters'] });
  assert.deepEqual(signUpFailure(invalid), { message: 'password must be longer than or equal to 8 characters.', actions: [] });
  assert.equal(signUpFailure(unavailable()).message, GENERIC_SIGN_UP);
  assert.equal(signUpFailure(new Error('Network Error')).message, GENERIC_SIGN_UP);
});

test('the route throttle’s 429 never shows its raw text, and reads Retry-After when sent', () => {
  for (const error of [throttled(), throttled('540'), throttled('30')]) {
    assert.doesNotMatch(error.message, /ThrottlerException/);
    assert.doesNotMatch(signUpFailure(error).message, /ThrottlerException/);
    assert.doesNotMatch(signInFailure(error).message, /ThrottlerException/);
    assert.doesNotMatch(resendFailure(error).message, /ThrottlerException/);
    assert.doesNotMatch(verifyFailure(error).message, /ThrottlerException/);
  }
  assert.equal(throttled().message, TOO_MANY);
  assert.equal(throttled().message, 'Too many attempts. Wait a few minutes and try again.');
  assert.equal(throttled('540').message, 'Too many attempts. Try again in 9 minutes.');
  assert.equal(throttled('540').retryAfterSeconds, 540);
  assert.equal(signInFailure(throttled('30')).message, 'Too many attempts. Try again in 30 seconds.');
  // A 429 a handler wrote words for keeps them.
  const cooldown = failed(429, { code: 'RATE_LIMIT_EXCEEDED', message: 'Please wait before requesting another verification code' });
  assert.equal(cooldown.message, 'Please wait before requesting another verification code');
});

test('Retry-After is read as seconds or as an HTTP date', () => {
  assert.equal(parseRetryAfter('120'), 120);
  assert.equal(parseRetryAfter(['45']), 45);
  assert.equal(parseRetryAfter(new Date(T0 + 90_000).toUTCString(), T0), 90);
  assert.equal(parseRetryAfter('soon'), null);
  assert.equal(parseRetryAfter(undefined), null);
  assert.equal(tooManyMessage(61), 'Too many attempts. Try again in 2 minutes.');
});

test('sign-in 403 EMAIL_NOT_VERIFIED: goes to the code step with Keystone’s ticket; codeSent false lets a new code be asked for at once', () => {
  const notSent = signInFailure(notVerified(false), 'asha@lotus.in');
  assert.equal(notSent.kind, 'verify');
  assert.deepEqual(notSent.pending, { email: 'asha@lotus.in', signUpTicket: TICKET, codeSent: false, expiresInMinutes: null });
  const record = makePending(notSent.pending, T0);
  assert.equal(initialCooldown(record, T0), 0);
  assert.match(codeStepIntro(record, T0).text, /Tap Send a new code/);

  const sent = signInFailure(notVerified(true), 'asha@lotus.in');
  const sentRecord = makePending(sent.pending, T0);
  assert.equal(initialCooldown(sentRecord, T0), 60);
  // Sign-in does not say when the code expires, so nothing is made up.
  assert.equal(codeStepIntro(sentRecord, T0).text, 'We’ve sent you a new code. Check your inbox and spam folder.');
});

test('sign-in 403 without context (an older backend) still opens the code step, for the typed e-mail, with resend allowed', () => {
  const outcome = signInFailure(failed(403, { reason: 'EMAIL_NOT_VERIFIED', message: 'Verify your email' }), 'asha@lotus.in');
  assert.equal(outcome.kind, 'verify');
  assert.deepEqual(outcome.pending, { email: 'asha@lotus.in', signUpTicket: null, codeSent: false, expiresInMinutes: null });
});

test('sign-in 401 (wrong password) reads as on the customer app, outlines the password, and says nothing about the account; other failures read plainly', () => {
  assert.deepEqual(signInFailure(wrongPassword(), 'asha@lotus.in'), { kind: 'error', message: 'Wrong email or password.', passwordRejected: true });
  assert.deepEqual(signInFailure(unavailable()), { kind: 'error', message: GENERIC_SIGN_IN });
  assert.deepEqual(signInFailure(new Error('Network Error')), { kind: 'error', message: GENERIC_SIGN_IN });
  // A different 403 is not mistaken for the code step.
  assert.equal(signInFailure(failed(403, { code: 'FORBIDDEN', message: 'This account is suspended' })).kind, 'error');
});

test('the pending sign-up survives a restart (SecureStore JSON), lasts 24 hours, and only gives its ticket to the same e-mail', () => {
  const record = makePending({ email: 'Asha@Lotus.in', signUpTicket: TICKET, codeSent: true, expiresInMinutes: 5 }, T0);
  const restored = parsePending(JSON.stringify(record));
  assert.deepEqual(restored, record);
  assert.equal(pendingIsFresh(restored, T0 + 23 * 3_600_000), true);
  assert.equal(pendingIsFresh(restored, T0 + 24 * 3_600_000), false);
  assert.equal(pendingFor(restored, 'asha@lotus.in', T0 + 1000), restored);
  assert.equal(pendingFor(restored, 'someone@else.in', T0 + 1000), null);
  assert.equal(ticketFor(restored, ' ASHA@lotus.in ', T0 + 1000), TICKET);
  assert.equal(ticketFor(restored, 'someone@else.in', T0 + 1000), undefined);
  assert.equal(ticketFor(restored, 'asha@lotus.in', T0 + 25 * 3_600_000), undefined);
  for (const junk of [null, '', 'not json', '{"email":1}', JSON.stringify({ email: 'a@b.in' })]) assert.equal(parsePending(junk), null);
});

test('verify: a ticket-less activation drops the password and says how to set one; a normal one says nothing', () => {
  assert.equal(verifyNotice({ accessToken: 'a', refreshToken: 'r', user: { id: 'u1' }, passwordSetupRequired: true }), PASSWORD_NOT_KEPT);
  assert.equal(PASSWORD_NOT_KEPT, 'Your account is ready. Your sign-up password wasn’t kept, so set one with Forgot password on the sign-in screen.');
  assert.equal(verifyNotice({ accessToken: 'a', refreshToken: 'r', user: { id: 'u1' } }), null);
});

test('verify failures: a wrong or expired code is cleared; 429 and 503 read plainly', () => {
  assert.deepEqual(verifyFailure(failed(401, { message: 'Invalid, expired, or already used verification code' })), { message: WRONG_CODE, clearCode: true });
  assert.equal(verifyFailure(throttled()).clearCode, false);
  assert.deepEqual(verifyFailure(unavailable()), { message: GENERIC_VERIFY, clearCode: false });
});

test('Verify waits while a new code is being sent (the resend voids the typed code)', () => {
  assert.deepEqual(verifyBlock({ email: 'asha@lotus.in', code: '123456', sending: true }), { silent: true, message: '' });
  assert.equal(verifyBlock({ email: 'asha@lotus.in', code: '123456', sending: false }), null);
  assert.match(verifyBlock({ email: 'asha@lotus.in', code: '123', sending: false }).message, /6-digit/);
  assert.match(verifyBlock({ email: '', code: '123456', sending: false }).message, /email/);
});

test('resend: success names the expiry when known; a 429 restarts the wait (Retry-After when sent); 503 allows a retry', () => {
  assert.equal(resentMessage(5), 'We’ve sent a new code. The code expires in 5 minutes.');
  assert.equal(resentMessage(null), 'We’ve sent a new code. Check your inbox and spam folder.');
  const cooldown = failed(429, { message: 'Please wait before requesting another verification code' });
  assert.deepEqual(resendFailure(cooldown), { message: 'Please wait before requesting another verification code.', cooldown: 60 });
  assert.deepEqual(resendFailure(throttled('120')), { message: 'Too many attempts. Try again in 2 minutes.', cooldown: 120 });
  assert.deepEqual(resendFailure(unavailable()), { message: RESEND_FAILED, cooldown: 0 });
});

test('the overlay: sign-up success says to check the e-mail, and the code step has its own words', () => {
  const headline = signUpHeadline({ email: 'asha@lotus.in', emailSent: true });
  assert.deepEqual(authStageCopy({ mode: 'join', state: 'success', headline }), { title: 'Check your email', sub: 'We sent a 6-digit code to asha@lotus.in.' });
  assert.equal(authStageCopy({ mode: 'join', state: 'failure' }).title, 'Unable to create partner account');
  assert.equal(authStageCopy({ mode: 'verify', state: 'failure' }).title, 'Code not accepted');
  assert.equal(authStageCopy({ mode: 'verify', state: 'working' }).title, 'Checking your code');
  assert.equal(authStageCopy({ mode: 'verify', state: 'success' }).title, 'Welcome to Keystone Partner');
  assert.equal(authStageCopy({ mode: 'signin', state: 'success' }).title, 'Welcome back');
  for (const state of ['working', 'success', 'failure']) assert.notEqual(authStageCopy({ mode: 'verify', state }).title, 'Unable to create partner account');
});

// The screens are thin over the decisions above; these checks only catch them drifting apart.
test('wiring: the provider sends the ticket and uses the long auth timeout; the screens use the decisions', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const provider = await read('providers/AuthProvider.tsx');
  assert.match(provider, /'\/auth\/email-otp\/request', \{ email \}, \{ timeout: AUTH_TIMEOUT \}/);
  assert.match(provider, /signUpTicket \? \{ signUpTicket \} : \{\}/);
  assert.match(provider, /pendingSignUp\.save\(makePending/);
  const verify = await read('app/(auth)/verify-email.tsx');
  assert.match(verify, /verifyBlock\(\{ email, code, sending: sendingRef\.current/);
  assert.match(verify, /mode: 'verify'/);
  const login = await read('app/(auth)/login.tsx');
  assert.match(login, /forgotPasswordHref\(/);
  assert.match(await read('app/(auth)/welcome.tsx'), /Finish verifying/);
  assert.match(await read('services/api.ts'), /apiErrorFields\(status, error\.response\?\.data, retryAfter/);
});
