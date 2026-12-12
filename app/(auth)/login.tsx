import { useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard } from 'react-native';
import { FormLogo, FormMessage, sentence, useAuthForm, validEmail } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { ApiError, friendlyError } from '@/services/api';
import { Button, Field, Screen } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

const GENERIC = 'Something went wrong. Check your details or connection and try again.';
const RESET_FAILED = 'We couldn’t send a reset link right now. Try again in a few minutes.';
const RESET_SENT = 'If a partner account uses this email, we’ve sent a password-reset link.';
type Message = { text: string; tone: 'bad' | 'info' } | null;

export default function Login() {
  const { signIn, requestPasswordReset } = useAuth();
  const { runAuth, isBusy } = useAuthMotion();
  const { fade, goBack, scrollRef, scrollToTop } = useAuthForm();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<Message>(null);
  const [resetting, setResetting] = useState(false);
  const emailRef = useRef<React.ComponentRef<typeof Field>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof Field>>(null);

  const fail = (text: string, field?: 'email' | 'password') => {
    setMessage({ text, tone: 'bad' });
    void AccessibilityInfo.announceForAccessibility(text);
    (field === 'email' ? emailRef : field === 'password' ? passwordRef : null)?.current?.focus();
  };

  const submit = () => {
    if (isBusy()) return;
    if (!validEmail(email)) return fail('Enter a valid business email address.', 'email');
    if (!password) return fail('Enter your password.', 'password');
    setMessage(null); Keyboard.dismiss();
    runAuth({
      mode: 'signin',
      scrollToTop,
      task: async () => {
        try { return { ok: true, commit: await signIn(email.trim().toLowerCase(), password) }; }
        catch (cause) { return { ok: false, message: cause instanceof ApiError && cause.status >= 400 && cause.status < 500 ? sentence(friendlyError(cause)) : GENERIC }; }
      },
      onError: text => fail(text || GENERIC),
    });
  };

  const reset = async () => {
    if (resetting || isBusy()) return;
    if (!validEmail(email)) return fail('Enter a valid business email address.', 'email');
    setResetting(true);
    try { await requestPasswordReset(email.trim().toLowerCase()); setMessage({ text: RESET_SENT, tone: 'info' }); void AccessibilityInfo.announceForAccessibility(RESET_SENT); }
    catch (cause) { fail(cause instanceof ApiError && cause.status >= 400 && cause.status < 500 ? sentence(friendlyError(cause)) : RESET_FAILED); }
    finally { setResetting(false); }
  };

  return (
    <Screen
      chromeOpacity={fade}
      scrollRef={scrollRef}
      header={{ kind: 'back', backLabel: 'Back', onBack: goBack, title: 'Sign in', sub: 'Your leads and bookings are waiting.' }}
      footer={<Button label="Sign in" onPress={submit} />}
    >
      <FormLogo />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message?.text} tone={message?.tone} />
        <Field
          ref={emailRef} label="Business email" value={email}
          onChangeText={v => { setEmail(v); setMessage(null); }}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress"
          returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Field
          ref={passwordRef} label="Password" value={password} secureToggle
          onChangeText={v => { setPassword(v); setMessage(null); }}
          autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit}
        />
      </Animated.View>
      {/* The design leaves this link out of the entrance fade. */}
      <Button label="Forgot password?" variant="ghost" block={false} busy={resetting} onPress={() => void reset()} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
    </Screen>
  );
}
