import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Keyboard, View } from 'react-native';
import { FormLogo, FormMessage, forgotPasswordHref, useAuthForm, validEmail, verifyEmailHref } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import { GENERIC_SIGN_IN as GENERIC, pendingIsFresh, signInFailure, signInFieldErrors, type PendingSignUp } from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { Button, Field, Screen } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

type Message = { text: string; tone: 'bad' | 'info' } | null;

export default function Login() {
  const { signIn } = useAuth();
  const { runAuth, isBusy } = useAuthMotion();
  const { logo, fade, ready, goBack, switchTo, scrollRef, scrollToTop } = useAuthForm();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const [email, setEmail] = useState(() => (Array.isArray(params.email) ? params.email[0] : params.email) ?? '');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<Message>(null);
  // As on the customer app: what is wrong with a field shows under it; a wrong password also outlines the password field in red.
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string }>({});
  const [passwordRejected, setPasswordRejected] = useState(false);
  const rejectedRef = useRef(false);
  // A sign-up on this phone still waiting for its code (kept across restarts): offer to finish it.
  const [pending, setPending] = useState<PendingSignUp | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void pendingSignUp.load().then(record => { if (active) setPending(pendingIsFresh(record) ? record : null); });
    return () => { active = false; };
  }, []));
  const emailRef = useRef<React.ComponentRef<typeof Field>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof Field>>(null);

  const fail = (text: string) => {
    setMessage({ text, tone: 'bad' });
    setPasswordRejected(rejectedRef.current);
    void AccessibilityInfo.announceForAccessibility(text);
  };

  const submit = () => {
    if (isBusy() || !ready()) return;
    const problems = signInFieldErrors({ email, password });
    setFieldError(problems);
    const first = problems.email ?? problems.password;
    if (first) { void AccessibilityInfo.announceForAccessibility(first); return; }
    setMessage(null); setPasswordRejected(false); rejectedRef.current = false; Keyboard.dismiss();
    runAuth({
      mode: 'signin',
      scrollToTop,
      task: async () => {
        try { return { ok: true, commit: await signIn(email.trim().toLowerCase(), password) }; }
        catch (cause) {
          // The password was right but the account is still waiting for its e-mailed code: send them to enter it. Keystone's ticket (which keeps
          // this password) and whether it sent a code just now are already kept on the phone for the code step.
          const failure = signInFailure(cause, email.trim().toLowerCase());
          if (failure.kind === 'verify') return { ok: false, message: failure.message, next: verifyEmailHref(failure.pending.email),
            headline: { title: 'Check your email', sub: 'Enter the code to finish creating your account.' } };
          rejectedRef.current = failure.passwordRejected === true;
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
      <FormLogo logo={logo} />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message?.text} tone={message?.tone} />
        <Field
          testID="login-email" ref={emailRef} label="Business email" value={email}
          error={fieldError.email} onChangeText={v => { setEmail(v); setFieldError(f => ({ ...f, email: undefined })); }}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress"
          returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Field
          testID="login-password" ref={passwordRef} label="Password" value={password} secureToggle
          error={fieldError.password} invalid={passwordRejected}
          onChangeText={v => { setPassword(v); setPasswordRejected(false); setFieldError(f => ({ ...f, password: undefined })); }}
          autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit}
        />
        {/* Inside the entrance fade, as on the customer app: nothing shows on its own while the logo glides in. */}
        {/* After a failed sign-in the link offers the way out, as on the customer app. */}
        <Button label={message?.tone === 'bad' ? 'Reset password' : 'Forgot password?'} variant="ghost" block={false} onPress={reset} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
        {pending ? (
          <View style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            <Button label={`Finish verifying ${pending.email}`} variant="ghost" icon="mail" block={false} onPress={() => switchTo(verifyEmailHref(pending.email))} />
          </View>
        ) : null}
      </Animated.View>
    </Screen>
  );
}
