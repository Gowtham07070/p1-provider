import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, View } from 'react-native';
import { FormLogo, FormMessage, forgotPasswordHref, useAuthForm, validEmail, verifyEmailHref } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { GENERIC_SIGN_IN as GENERIC, pendingIsFresh, signInFailure, type PendingSignUp } from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { Button, Field, Screen } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

type Message = { text: string; tone: 'bad' | 'info' } | null;

export default function Login() {
  const { signIn } = useAuth();
  const { runAuth, isBusy } = useAuthMotion();
  const { fade, goBack, switchTo, scrollRef, scrollToTop } = useAuthForm();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const [email, setEmail] = useState(() => (Array.isArray(params.email) ? params.email[0] : params.email) ?? '');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<Message>(null);
  // A sign-up on this phone still waiting for its code (kept across restarts): offer to finish it.
  const [pending, setPending] = useState<PendingSignUp | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void pendingSignUp.load().then(record => { if (active) setPending(pendingIsFresh(record) ? record : null); });
    return () => { active = false; };
  }, []));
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
        catch (cause) {
          // The password was right but the account is still waiting for its e-mailed code: send them to enter it. Keystone's ticket (which keeps
          // this password) and whether it sent a code just now are already kept on the phone for the code step.
          const failure = signInFailure(cause, email.trim().toLowerCase());
          if (failure.kind === 'verify') return { ok: false, message: failure.message, next: verifyEmailHref(failure.pending.email) };
          return { ok: false, message: failure.message };
        }
      },
      onError: text => fail(text || GENERIC),
    });
  };

  // The reset screen, with the e-mail typed here filled in. Its link also finishes a sign-up whose code was never entered.
  const reset = () => switchTo(forgotPasswordHref(validEmail(email) ? email.trim().toLowerCase() : undefined));

  return (
    <Screen
      chromeOpacity={fade}
      scrollRef={scrollRef}
      header={{ kind: 'back', backLabel: 'Back', onBack: goBack, title: 'Sign in', sub: 'Your leads and bookings are waiting.' }}
      footer={<Button testID="login-submit" label="Sign in" onPress={submit} />}
    >
      <FormLogo />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message?.text} tone={message?.tone} />
        <Field
          testID="login-email" ref={emailRef} label="Business email" value={email}
          onChangeText={v => { setEmail(v); setMessage(null); }}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress"
          returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Field
          testID="login-password" ref={passwordRef} label="Password" value={password} secureToggle
          onChangeText={v => { setPassword(v); setMessage(null); }}
          autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit}
        />
      </Animated.View>
      {/* The design leaves this link out of the entrance fade. */}
      <Button label="Forgot password?" variant="ghost" block={false} onPress={reset} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
      {pending ? (
        <View style={{ marginTop: 4, alignSelf: 'flex-start' }}>
          <Button label={`Finish verifying ${pending.email}`} variant="ghost" icon="mail" block={false} onPress={() => switchTo(verifyEmailHref(pending.email))} />
        </View>
      ) : null}
    </Screen>
  );
}
