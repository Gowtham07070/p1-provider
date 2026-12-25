import assert from 'node:assert/strict';
import test from 'node:test';
import { apiErrorFields } from '../services/api-error.mjs';
import {
  codeSentText, codeSentView, displayPhone, newPhoneProblem, phoneChangeResult, phoneChangedText, phoneErrorMessage, phoneStatusView, tenDigitMobile,
} from '../services/phone.mjs';

/** Sample answers shaped as keystone-backend sends them (src/services/auth/phone-verification.service.ts), as services/api.ts turns them into errors. */
const failed = (status, body = {}) => ({ status, ...apiErrorFields(status, { statusCode: status, details: [], ...body }, undefined, `Request failed with status code ${status}`) });

test('the number reads as confirmed, and how; unconfirmed says our team will call while SMS is off', () => {
  assert.deepEqual(phoneStatusView({ phone: '9876543210', phoneVerifiedAt: '2026-12-20T10:00:00.000Z', phoneVerifiedVia: 'STAFF', smsAvailable: false }),
    { title: '+91 98765 43210', sub: 'Confirmed by our team on a call', tag: 'Confirmed', tone: 'ok', action: null });
  assert.equal(phoneStatusView({ phone: '9876543210', phoneVerifiedAt: '2026-12-20T10:00:00.000Z', phoneVerifiedVia: 'SMS', smsAvailable: true }).sub, 'Confirmed by SMS code');
  const waiting = phoneStatusView({ phone: '9876543210', phoneVerifiedAt: null, phoneVerifiedVia: null, smsAvailable: false });
  assert.equal(waiting.sub, 'Not confirmed yet — our team will call you to confirm it.');
  assert.equal(waiting.action, null);
  const sms = phoneStatusView({ phone: '9876543210', phoneVerifiedAt: null, phoneVerifiedVia: null, smsAvailable: true });
  assert.equal(sms.action, 'confirm');
  assert.equal(phoneStatusView({ phone: null, phoneVerifiedAt: null, phoneVerifiedVia: null, smsAvailable: false }).title, 'No phone number');
  assert.equal(phoneStatusView(null), null);
});

test('a typed number is accepted in the shapes Keystone accepts, and sent as typed', () => {
  for (const typed of ['9876543210', '98765 43210', '+91 98765-43210', '09876543210', '0091 9876543210', '(+91) 98765 43210']) {
    assert.equal(tenDigitMobile(typed), '9876543210', typed);
    assert.equal(newPhoneProblem(typed), null, typed);
  }
  for (const typed of ['', '12345', '5876543210', '98765432101']) assert.equal(newPhoneProblem(typed), 'Enter a 10-digit Indian mobile number.', typed);
  assert.equal(displayPhone('+91 98765 43210'), '+91 98765 43210');
});

test('a change while SMS is off happens at once and waits for our team; with SMS it needs the code sent to the new number', () => {
  const now = phoneChangeResult({ changed: true, codeSent: false, phone: '9876543210', phoneVerifiedAt: null, phoneVerifiedVia: null });
  assert.deepEqual(now, { step: 'done', phone: '9876543210', confirmed: false, via: null });
  assert.equal(phoneChangedText(now), 'Your number is now +91 98765 43210. It isn’t confirmed yet — our team will call you on it to confirm it.');
  const code = phoneChangeResult({ codeSent: true, changed: false, phone: '••••••3210', expiresInMinutes: 10, resendAfterSeconds: 60 });
  assert.deepEqual(code, { step: 'code', masked: '••••••3210', expiresInMinutes: 10, resendAfterSeconds: 60 });
  assert.equal(codeSentText(code), 'We sent a 6-digit code to ••••••3210. The code expires in 10 minutes.');
  const confirmed = phoneChangeResult({ changed: true, phone: '9876543210', phoneVerifiedAt: '2026-12-25T06:00:00.000Z', phoneVerifiedVia: 'SMS' });
  assert.equal(confirmed.confirmed, true);
  assert.equal(phoneChangeResult({}), null);
  assert.deepEqual(codeSentView({ codeSent: true, phone: '••••••3210' }), { masked: '••••••3210', expiresInMinutes: null, resendAfterSeconds: 60 });
});

test('each phone refusal has its own words', () => {
  assert.equal(phoneErrorMessage(failed(403, { reason: 'WRONG_PASSWORD', message: 'That password is not right.' })), 'That password is not right.');
  assert.equal(phoneErrorMessage(failed(409, { reason: 'NO_CHANGE', message: 'That is already your phone number.' })), 'That is already your phone number.');
  assert.match(phoneErrorMessage(failed(409, { reason: 'PHONE_IN_USE', message: 'x' })), /another Keystone account/);
  assert.match(phoneErrorMessage(failed(409, { reason: 'NO_PHONE', message: 'x' })), /Add a phone number/);
  assert.match(phoneErrorMessage(failed(503, { reason: 'SMS_NOT_CONFIGURED', message: 'Phone codes by SMS are not available yet.' })), /our team will call you/i);
  assert.match(phoneErrorMessage(failed(401, { message: 'Invalid, expired, or already used verification code' })), /wrong or has expired/);
  assert.equal(phoneErrorMessage(failed(400, { message: ['Enter a 10-digit Indian mobile number'] })), 'Enter a 10-digit Indian mobile number.');
  assert.equal(phoneErrorMessage(failed(429, { message: 'ThrottlerException: Too Many Requests' })), 'Too many attempts. Wait a few minutes and try again.');
  assert.equal(phoneErrorMessage(failed(429, { message: 'Please wait before requesting another code' })), 'Please wait before requesting another code.');
  // 403 WRONG_PASSWORD is not turned into "You do not have access".
  assert.doesNotMatch(phoneErrorMessage(failed(403, { reason: 'WRONG_PASSWORD', message: 'That password is not right.' })), /access/);
  assert.equal(phoneErrorMessage(new Error('Network Error')), 'That didn’t go through. Check your connection and try again.');
});
