import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { loginHref, validEmail } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { Banner, Button, Field, Screen } from '@/ui';

/**
 * Sends the reset email through POST /auth/forgot-password, opened from Sign in (and from Become a partner when the e-mail already has an
 * account) with the e-mail filled in. The answer is the same whether or not the account exists. The link opens a web page where the new
 * password is set; for an account whose e-mailed code was never entered, that also activates it.
 */
export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const [email, setEmail] = useState(() => (Array.isArray(params.email) ? params.email[0] : params.email) ?? '');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  // Back goes to Sign in with the e-mail typed here, wherever this screen was opened from.
  const back = () => router.replace(loginHref(validEmail(email) ? email.trim().toLowerCase() : undefined));
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { backRef.current(); return true; });
    return () => sub.remove();
  }, []);

  const submit = async () => {
    if (lock.current) return;
    if (!validEmail(email)) { setError('Enter the email you signed up with.'); return; }
    lock.current = true; setBusy(true); setError(''); Keyboard.dismiss();
    try { await requestPasswordReset(email.trim().toLowerCase()); setSent(true); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Sign in', onBack: back, title: 'Reset your password', sub: 'We’ll email you a link to choose a new password. If you never entered your sign-up code, the link finishes setting up your account too.' }}
      footer={<Button label={sent ? 'Send again' : 'Send reset link'} onPress={() => void submit()} busy={busy} />}
    >
      {sent ? <Banner tone="ok" icon="check">If a partner account uses this email, the link is on its way. Check your inbox and spam folder.</Banner> : null}
      <Field label="Business email" value={email} error={error} onChangeText={v => { setEmail(v); setError(''); }} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => void submit()} />
    </Screen>
  );
}
