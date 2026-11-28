import { useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { Banner, Button, Field, Screen } from '@/ui';

/** Sends the reset email through POST /auth/forgot-password. The answer is the same whether or not the account exists. */
export default function ForgotPassword() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async () => {
    if (lock.current) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter the email you signed up with.'); return; }
    lock.current = true; setBusy(true); setError(''); Keyboard.dismiss();
    try { await requestPasswordReset(email.trim().toLowerCase()); setSent(true); }
    catch (cause) { setError(friendlyError(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Sign in', title: 'Reset your password', sub: 'We’ll email you a link to choose a new password.' }}
      footer={<Button label={sent ? 'Send again' : 'Send reset link'} onPress={() => void submit()} busy={busy} />}
    >
      {sent ? <Banner tone="ok" icon="check">If a partner account uses this email, the link is on its way. Check your inbox and spam folder.</Banner> : null}
      <Field label="Business email" value={email} error={error} onChangeText={v => { setEmail(v); setError(''); }} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => void submit()} />
    </Screen>
  );
}
