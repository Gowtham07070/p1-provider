import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CHECK_FIELD, WRONG_PASSWORD, mobileDigits, signInFailure, signInFieldErrors, signUpFieldErrors, signUpServerFieldErrors } from '../services/auth-flow.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const good = { fullName: 'Asha Rao', businessName: 'Lotus Decor', email: 'asha@lotus.in', phone: '98765 43210', password: 'longenough1', confirm: 'longenough1' };
const failed = (status, body = {}) => Object.assign(new Error(body.message ?? 'failed'), { status, ...body });

test('Sign in: each field says what is wrong under it, in the customer app’s words', () => {
  assert.deepEqual(signInFieldErrors({ email: '', password: '' }), { email: 'Enter a valid email address.', password: 'Enter your password.' });
  assert.deepEqual(signInFieldErrors({ email: 'asha@lotus', password: 'x' }), { email: 'Enter a valid email address.' });
  assert.deepEqual(signInFieldErrors({ email: ' asha@lotus.in ', password: 'x' }), {});
  // A wrong password: the customer app's banner line, and the password field outlined (no message of its own).
  assert.equal(WRONG_PASSWORD, 'Wrong email or password.');
  assert.deepEqual(signInFailure(failed(401, { message: 'Invalid email or password' })), { kind: 'error', message: WRONG_PASSWORD, passwordRejected: true });
  assert.equal(signInFailure(failed(500)).passwordRejected, undefined);
});

test('Become a partner: every field is checked at once, with the customer app’s wording', () => {
  assert.deepEqual(signUpFieldErrors(good), {});
  assert.deepEqual(signUpFieldErrors({}), {
    fullName: 'Enter your full name.', businessName: 'Enter your business name.', email: 'Enter a valid email address.',
    phone: 'Phone number is required.', password: 'At least 8 characters.', confirm: 'Confirm your password.',
  });
  assert.equal(signUpFieldErrors({ ...good, fullName: '1234' }).fullName, 'Enter your full name.');
  assert.equal(signUpFieldErrors({ ...good, fullName: 'A'.repeat(121) }).fullName, 'At most 120 characters.');
  assert.equal(signUpFieldErrors({ ...good, phone: '98765' }).phone, 'Enter all 10 digits (5 so far).');
  assert.equal(signUpFieldErrors({ ...good, phone: '58765 43210' }).phone, 'Must start with 6, 7, 8 or 9.');
  assert.equal(signUpFieldErrors({ ...good, password: 'short', confirm: 'short' }).password, 'At least 8 characters.');
  assert.equal(signUpFieldErrors({ ...good, confirm: 'different1' }).confirm, 'Passwords do not match.');
  // A pasted +91 or leading 0 never shifts the number.
  assert.equal(mobileDigits('+91 98765 43210'), '9876543210');
  assert.equal(mobileDigits('09876543210'), '9876543210');
});

test('Become a partner: a value Keystone refuses shows under its field, and the banner points to it', () => {
  assert.deepEqual(signUpServerFieldErrors(failed(400, { message: 'email must be an email' })), { email: 'email must be an email.' });
  assert.deepEqual(signUpServerFieldErrors(failed(400, { message: 'Business name is too long' })), { businessName: 'Business name is too long.' });
  assert.deepEqual(signUpServerFieldErrors(failed(400, { message: 'password must be longer than or equal to 8 characters' })), { password: 'password must be longer than or equal to 8 characters.' });
  assert.deepEqual(signUpServerFieldErrors(failed(400, { message: 'Passwords do not match' })), { confirm: 'Passwords do not match.' });
  assert.deepEqual(signUpServerFieldErrors(failed(409, { message: 'An account with this email exists' })), {});
  assert.deepEqual(signUpServerFieldErrors(failed(500)), {});
  assert.equal(CHECK_FIELD, 'Check the highlighted field.');
});

test('the forms show field errors under the fields, outline a wrong password, and clear an error when its field is edited', async () => {
  const [login, register, field, form] = await Promise.all(['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'ui/Field.tsx', 'components/auth/AuthForm.tsx'].map(read));
  // Field: the error ring without a message, as the customer Field's `invalid`.
  assert.match(field, /const flagged = !!error \|\| !!invalid;/);
  // Sign in.
  assert.match(login, /error=\{fieldError\.email\} onChangeText=\{v => \{ setEmail\(v\); setFieldError\(f => \(\{ \.\.\.f, email: undefined \}\)\); \}\}/);
  assert.match(login, /error=\{fieldError\.password\} invalid=\{passwordRejected\}/);
  assert.match(login, /setPasswordRejected\(false\); setFieldError\(f => \(\{ \.\.\.f, password: undefined \}\)\)/);
  assert.match(login, /label=\{message\?\.tone === 'bad' \? 'Reset password' : 'Forgot password\?'\}/);
  assert.doesNotMatch(login, /Enter a valid business email address/);
  // Become a partner: every field carries its error, and editing clears it.
  for (const key of ['fullName', 'businessName', 'email', 'phone', 'password', 'confirm']) assert.match(register, new RegExp(`ref=\\{refs\\.${key}\\} error=\\{errors\\.${key}\\}`));
  assert.match(register, /setErrors\(e => \(\{ \.\.\.e, \[key\]: undefined/);
  assert.match(register, /fieldErrorsRef\.current = signUpServerFieldErrors\(cause\);/);
  // The banner sits 10 pt under the logo, above the fields, as on the customer app.
  assert.match(form, /accessibilityLiveRegion="polite" style=\{\{ marginTop: 10 \}\}><Banner tone=\{tone === 'bad' \? 'bad' : 'brand'\} icon=\{tone === 'bad' \? 'alert' : null\}/);
});
