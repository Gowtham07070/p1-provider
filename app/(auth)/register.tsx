import { useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Linking, Text, View } from 'react-native';
import { FormLogo, FormMessage, forgotPasswordHref, loginHref, useAuthForm, validEmail, verifyEmailHref } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { GENERIC_SIGN_UP as GENERIC, signUpFailure, signUpHeadline } from '@/services/auth-flow.mjs';
import { Button, Field, Screen, useTokens } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

const TERMS_URL = process.env.EXPO_PUBLIC_PARTNER_TERMS_URL;
type Key = 'fullName' | 'businessName' | 'email' | 'phone' | 'password' | 'confirm';
type Form = Record<Key, string>;

/** 9900123456 → "99001 23456". */
const formatMobile = (raw: string) => {
  const digits = raw.replace(/\D/g, '').replace(/^91(?=\d{10})/, '').slice(0, 10);
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
};

/** The design's checks, in the order the fields appear. */
function check(form: Form): [string, Key] | null {
  const name = form.fullName.trim();
  if (!name || !/[A-Za-z]/.test(name) || name.length > 120) return ['Enter your full name, including at least one letter.', 'fullName'];
  const business = form.businessName.trim();
  if (!business || business.length > 120) return ['Enter your business name.', 'businessName'];
  if (!validEmail(form.email)) return ['Enter a valid business email address.', 'email'];
  if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\s/g, ''))) return ['Enter a valid 10-digit Indian mobile number.', 'phone'];
  if (form.password.length < 8 || form.password.length > 128) return ['Password must be 8–128 characters long.', 'password'];
  if (!form.confirm) return ['Confirm your password.', 'confirm'];
  if (form.confirm !== form.password) return ['Passwords do not match.', 'confirm'];
  return null;
}

export default function Register() {
  const t = useTokens();
  const { register: signup } = useAuth();
  const { runAuth, isBusy } = useAuthMotion();
  const { fade, goBack, switchTo, scrollRef, scrollToTop } = useAuthForm();
  const [form, setForm] = useState<Form>({ fullName: '', businessName: '', email: '', phone: '', password: '', confirm: '' });
  const [message, setMessage] = useState('');
  // An account already uses this e-mail or number: offer Sign in and Forgot password beside the message.
  const [existing, setExisting] = useState(false);
  const actionsRef = useRef<string[]>([]);
  const refs: Record<Key, React.RefObject<React.ComponentRef<typeof Field> | null>> = {
    fullName: useRef(null), businessName: useRef(null), email: useRef(null), phone: useRef(null), password: useRef(null), confirm: useRef(null),
  };
  const set = (key: Key) => (value: string) => { setForm(f => ({ ...f, [key]: key === 'phone' ? formatMobile(value) : value })); setMessage(''); setExisting(false); };
  const fail = (text: string, key?: Key, offerSignIn = false) => {
    setMessage(text); setExisting(offerSignIn);
    void AccessibilityInfo.announceForAccessibility(text);
    if (key) refs[key].current?.focus();
  };

  const submit = () => {
    if (isBusy()) return;
    const problem = check(form);
    if (problem) return fail(...problem);
    setMessage(''); setExisting(false); Keyboard.dismiss();
    runAuth({
      mode: 'join',
      scrollToTop,
      task: async () => {
        actionsRef.current = [];
        try {
          // The account is created pending: a code has been e-mailed (or could not be, emailSent false), and the app asks for it before anyone is signed in.
          const pending = await signup({ name: form.fullName.trim(), businessName: form.businessName.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.replace(/\s/g, ''), password: form.password, confirmPassword: form.confirm });
          return { ok: true, commit: () => undefined, next: verifyEmailHref(pending.email), headline: signUpHeadline(pending) };
        } catch (cause) {
          const failure = signUpFailure(cause);
          actionsRef.current = failure.actions;
          return { ok: false, message: failure.message };
        }
      },
      onError: text => fail(text || GENERIC, undefined, actionsRef.current.includes('signin')),
    });
  };
  const typedEmail = validEmail(form.email) ? form.email.trim().toLowerCase() : undefined;

  return (
    <Screen
      chromeOpacity={fade}
      scrollRef={scrollRef}
      header={{ kind: 'back', backLabel: 'Back', onBack: goBack, title: 'Become a partner', sub: 'Create your account, then set up your business. Our team checks every partner before they go live.' }}
      footer={<>
        <Button testID="register-submit" label="Create account" onPress={submit} />
        <Text style={{ fontSize: 12, lineHeight: 17, color: t.secondary, textAlign: 'center' }}>
          By continuing you agree to the {TERMS_URL ? <Text accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} style={{ color: t.link, fontWeight: '600' }}>Partner terms</Text> : <Text style={{ color: t.link, fontWeight: '600' }}>Partner terms</Text>}.
        </Text>
      </>}
    >
      <FormLogo />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message} action={existing ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button label="Sign in" size="sm" variant="secondary" block={false} onPress={() => switchTo(loginHref(typedEmail))} />
            <Button label="Forgot password" size="sm" variant="ghost" block={false} onPress={() => switchTo(forgotPasswordHref(typedEmail))} />
          </View>
        ) : undefined} />
        <Field testID="register-name" ref={refs.fullName} label="Your name" value={form.fullName} onChangeText={set('fullName')} maxLength={120} autoComplete="name" textContentType="name" autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.businessName.current?.focus()} />
        <Field testID="register-business" ref={refs.businessName} label="Business name" value={form.businessName} onChangeText={set('businessName')} maxLength={120} autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.email.current?.focus()} />
        <Field testID="register-email" ref={refs.email} label="Business email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => refs.phone.current?.focus()} />
        <Field testID="register-phone" ref={refs.phone} label="Mobile number" prefix="+91" value={form.phone} hint="Customers who book you can reach you on this number." onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber" maxLength={11} returnKeyType="next" onSubmitEditing={() => refs.password.current?.focus()} />
        <Field testID="register-password" ref={refs.password} label="Password" value={form.password} secureToggle hint="At least 8 characters." onChangeText={set('password')} maxLength={128} autoComplete="new-password" textContentType="newPassword" returnKeyType="next" onSubmitEditing={() => refs.confirm.current?.focus()} />
        <Field testID="register-confirm" ref={refs.confirm} label="Confirm password" value={form.confirm} secureToggle onChangeText={set('confirm')} maxLength={128} autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={submit} />
      </Animated.View>
    </Screen>
  );
}
