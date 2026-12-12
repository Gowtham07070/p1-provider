import { useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, Linking, Text } from 'react-native';
import { FormLogo, FormMessage, sentence, useAuthForm, validEmail } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { ApiError, friendlyError } from '@/services/api';
import { Button, Field, Screen, useTokens } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

const TERMS_URL = process.env.EXPO_PUBLIC_PARTNER_TERMS_URL;
const GENERIC = 'We couldn’t create your partner account. Check your connection and try again.';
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
  const { fade, goBack, scrollRef, scrollToTop } = useAuthForm();
  const [form, setForm] = useState<Form>({ fullName: '', businessName: '', email: '', phone: '', password: '', confirm: '' });
  const [message, setMessage] = useState('');
  const refs: Record<Key, React.RefObject<React.ComponentRef<typeof Field> | null>> = {
    fullName: useRef(null), businessName: useRef(null), email: useRef(null), phone: useRef(null), password: useRef(null), confirm: useRef(null),
  };
  const set = (key: Key) => (value: string) => { setForm(f => ({ ...f, [key]: key === 'phone' ? formatMobile(value) : value })); setMessage(''); };
  const fail = (text: string, key?: Key) => {
    setMessage(text);
    void AccessibilityInfo.announceForAccessibility(text);
    if (key) refs[key].current?.focus();
  };

  const submit = () => {
    if (isBusy()) return;
    const problem = check(form);
    if (problem) return fail(...problem);
    setMessage(''); Keyboard.dismiss();
    runAuth({
      mode: 'join',
      scrollToTop,
      task: async () => {
        try {
          const commit = await signup({ name: form.fullName.trim(), businessName: form.businessName.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.replace(/\s/g, ''), password: form.password, confirmPassword: form.confirm });
          return { ok: true, commit };
        } catch (cause) {
          return { ok: false, message: cause instanceof ApiError && cause.status >= 400 && cause.status < 500 ? sentence(friendlyError(cause)) : GENERIC };
        }
      },
      onError: text => fail(text || GENERIC),
    });
  };

  return (
    <Screen
      chromeOpacity={fade}
      scrollRef={scrollRef}
      header={{ kind: 'back', backLabel: 'Back', onBack: goBack, title: 'Become a partner', sub: 'Create your account, then set up your business. Our team checks every partner before they go live.' }}
      footer={<>
        <Button label="Create account" onPress={submit} />
        <Text style={{ fontSize: 12, lineHeight: 17, color: t.secondary, textAlign: 'center' }}>
          By continuing you agree to the {TERMS_URL ? <Text accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} style={{ color: t.link, fontWeight: '600' }}>Partner terms</Text> : <Text style={{ color: t.link, fontWeight: '600' }}>Partner terms</Text>}.
        </Text>
      </>}
    >
      <FormLogo />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message} />
        <Field ref={refs.fullName} label="Your name" value={form.fullName} onChangeText={set('fullName')} maxLength={120} autoComplete="name" textContentType="name" autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.businessName.current?.focus()} />
        <Field ref={refs.businessName} label="Business name" value={form.businessName} onChangeText={set('businessName')} maxLength={120} autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.email.current?.focus()} />
        <Field ref={refs.email} label="Business email" value={form.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => refs.phone.current?.focus()} />
        <Field ref={refs.phone} label="Mobile number" prefix="+91" value={form.phone} hint="Customers who book you can reach you on this number." onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber" maxLength={11} returnKeyType="next" onSubmitEditing={() => refs.password.current?.focus()} />
        <Field ref={refs.password} label="Password" value={form.password} secureToggle hint="At least 8 characters." onChangeText={set('password')} maxLength={128} autoComplete="new-password" textContentType="newPassword" returnKeyType="next" onSubmitEditing={() => refs.confirm.current?.focus()} />
        <Field ref={refs.confirm} label="Confirm password" value={form.confirm} secureToggle onChangeText={set('confirm')} maxLength={128} autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={submit} />
      </Animated.View>
    </Screen>
  );
}
