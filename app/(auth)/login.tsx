import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { Banner, Button, Field, Screen } from '@/ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const passwordRef = useRef<React.ComponentRef<typeof Field>>(null);

  const submit = async () => {
    if (lock.current) return;
    const next = { email: EMAIL.test(email.trim()) ? undefined : 'Enter your business email.', password: password ? undefined : 'Enter your password.' };
    setErrors(next);
    if (next.email || next.password) { void AccessibilityInfo.announceForAccessibility('Check the highlighted fields.'); return; }
    lock.current = true; setBusy(true); Keyboard.dismiss();
    try { await signIn(email.trim().toLowerCase(), password); router.replace('/(tabs)/dashboard'); }
    catch (cause) { const server = friendlyError(cause); setErrors({ server }); void AccessibilityInfo.announceForAccessibility(`Could not sign in. ${server}`); }
    finally { lock.current = false; setBusy(false); }
  };

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Back', title: 'Sign in', sub: 'Your leads and bookings are waiting.' }}
      footer={<Button label="Sign in" onPress={() => void submit()} busy={busy} />}
    >
      {errors.server ? <Banner tone="bad" icon="alert">{errors.server}</Banner> : null}
      <Field
        label="Business email" value={email} error={errors.email}
        onChangeText={v => { setEmail(v); setErrors(e => ({ ...e, email: undefined, server: undefined })); }}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress"
        returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Field
        ref={passwordRef} label="Password" value={password} error={errors.password} secureToggle
        onChangeText={v => { setPassword(v); setErrors(e => ({ ...e, password: undefined, server: undefined })); }}
        autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()}
      />
      <Button label="Forgot password?" variant="ghost" block={false} onPress={() => router.push('/(auth)/forgot-password')} style={{ marginTop: 8 }} />
    </Screen>
  );
}
