import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Linking, Text } from 'react-native';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { Banner, Button, Field, Screen, useTokens } from '@/ui';

const TERMS_URL = process.env.EXPO_PUBLIC_PARTNER_TERMS_URL;
const schema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.'),
  businessName: z.string().trim().min(2, 'Enter your business name.'),
  email: z.string().trim().email('Enter a valid business email.'),
  phone: z.string().trim().min(1, 'Mobile number is required.').refine(value => /^[6-9]\d{9}$/.test(value.replace(/\s/g, '')), 'Enter a valid 10-digit Indian mobile number.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128, 'Password must be at most 128 characters.'),
});
type Form = z.infer<typeof schema>;
type Errors = Partial<Record<keyof Form, string>>;

/** 9900123456 → "99001 23456". */
const formatMobile = (raw: string) => {
  const digits = raw.replace(/\D/g, '').replace(/^91(?=\d{10})/, '').slice(0, 10);
  return digits.length > 5 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
};

export default function Register() {
  const t = useTokens();
  const { register: signup } = useAuth();
  const [form, setForm] = useState<Form>({ fullName: '', businessName: '', email: '', phone: '', password: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const refs = { businessName: useRef<React.ComponentRef<typeof Field>>(null), email: useRef<React.ComponentRef<typeof Field>>(null), phone: useRef<React.ComponentRef<typeof Field>>(null), password: useRef<React.ComponentRef<typeof Field>>(null) };
  const set = (key: keyof Form) => (value: string) => { setForm(f => ({ ...f, [key]: key === 'phone' ? formatMobile(value) : value })); setErrors(e => ({ ...e, [key]: undefined })); setServerError(''); };

  const submit = async () => {
    if (lock.current) return;
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) { const key = issue.path[0] as keyof Form; next[key] ??= issue.message; }
      setErrors(next);
      void AccessibilityInfo.announceForAccessibility('Check the highlighted fields.');
      return;
    }
    lock.current = true; setBusy(true); Keyboard.dismiss();
    try {
      // One password field with a show control, so the confirmation is the same value.
      await signup({ name: form.fullName.trim(), businessName: form.businessName.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.replace(/\s/g, ''), password: form.password, confirmPassword: form.password });
      router.replace('/(onboarding)');
    } catch (cause) {
      const message = friendlyError(cause);
      setServerError(message);
      void AccessibilityInfo.announceForAccessibility(`Could not create account. ${message}`);
    } finally { lock.current = false; setBusy(false); }
  };

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Back', title: 'Become a partner', sub: 'Create your account, then set up your business. Our team checks every partner before they go live.' }}
      footer={<>
        <Button label="Create account" onPress={() => void submit()} busy={busy} />
        <Text style={{ fontSize: 12, lineHeight: 17, color: t.secondary, textAlign: 'center' }}>
          By continuing you agree to the {TERMS_URL ? <Text accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} style={{ color: t.link }}>Partner terms</Text> : 'Partner terms'}.
        </Text>
      </>}
    >
      {serverError ? <Banner tone="bad" icon="alert">{serverError}</Banner> : null}
      <Field label="Your name" value={form.fullName} error={errors.fullName} onChangeText={set('fullName')} autoComplete="name" textContentType="name" autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.businessName.current?.focus()} />
      <Field ref={refs.businessName} label="Business name" value={form.businessName} error={errors.businessName} onChangeText={set('businessName')} autoCapitalize="words" returnKeyType="next" onSubmitEditing={() => refs.email.current?.focus()} />
      <Field ref={refs.email} label="Business email" value={form.email} error={errors.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => refs.phone.current?.focus()} />
      <Field ref={refs.phone} label="Mobile number" prefix="+91" value={form.phone} error={errors.phone} hint="Customers who book you can reach you on this number." onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber" maxLength={11} returnKeyType="next" onSubmitEditing={() => refs.password.current?.focus()} />
      <Field ref={refs.password} label="Password" value={form.password} error={errors.password} secureToggle hint="At least 8 characters." onChangeText={set('password')} autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={() => void submit()} />
    </Screen>
  );
}
