import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, Keyboard } from 'react-native';
import { FormLogo, FormMessage, useAuthForm, validEmail } from '@/components/auth/AuthForm';
import { useAuth } from '@/providers/AuthProvider';
import {
  GENERIC_VERIFY as GENERIC, RESEND_SECONDS, codeStepIntro, codeStepSubtitle, initialCooldown, pendingFor, resendFailure, resentMessage, verifyBlock, verifyFailure,
  type PendingSignUp,
} from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { Button, OtpBoxes, Screen } from '@/ui';
import { useAuthMotion } from '@/ui/AuthMotion';

const CODE_LENGTH = 6;
type Message = { text: string; tone: 'bad' | 'info' } | null;

/**
 * Enter the 6-digit code e-mailed when a partner signs up (XAPP-0010). A correct code activates the account and signs the partner in.
 * What Keystone said when the code step opened (whether a code was sent, when it expires) comes from the pending sign-up kept on the
 * phone, so this screen also works after a restart; the ticket kept with it is sent with the code so the sign-up password is kept.
 */
export default function VerifyEmail() {
  const { verifyEmail, requestEmailCode } = useAuth();
  const { runAuth, isBusy } = useAuthMotion();
  const { logo, fade, ready, goBack, scrollRef, scrollToTop } = useAuthForm();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const email = (Array.isArray(params.email) ? params.email[0] : params.email ?? '').trim().toLowerCase();
  const [record, setRecord] = useState<PendingSignUp | null>(() => pendingFor(pendingSignUp.peek(), email));
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<Message>(() => codeStepIntro(record));
  // No code was sent (emailSent / codeSent false): a new one can be asked for at once. Otherwise the rest of Keystone's gap.
  const [cooldown, setCooldown] = useState(() => initialCooldown(record));
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const clearCodeRef = useRef(false);

  // Opened without the record in memory (after a restart): read it from the phone.
  useEffect(() => {
    if (record) return;
    let active = true;
    void pendingSignUp.load().then(stored => {
      const found = pendingFor(stored, email);
      if (!active || !found) return;
      setRecord(found);
      setCooldown(initialCooldown(found));
      setMessage(current => current ?? codeStepIntro(found));
    });
    return () => { active = false; };
  }, [email]); // eslint-disable-line react-hooks/exhaustive-deps

  // Counts the wait before a new code can be asked for.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown(seconds => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const fail = (text: string) => {
    setMessage({ text, tone: 'bad' });
    void AccessibilityInfo.announceForAccessibility(text);
  };

  const submit = () => {
    if (isBusy() || !ready()) return;
    // A new code being sent voids the one typed here, so Verify waits for the resend to finish.
    const blocked = verifyBlock({ email, code, sending: sendingRef.current, length: CODE_LENGTH });
    if (blocked) { if (!blocked.silent) fail(blocked.message); return; }
    setMessage(null); Keyboard.dismiss();
    runAuth({
      mode: 'verify',
      scrollToTop,
      task: async () => {
        clearCodeRef.current = false;
        try {
          const { commit, notice } = await verifyEmail(email, code);
          // Activated without the sign-up password (no valid ticket): say how to set one once the app has opened. It does not hold them up.
          return { ok: true, commit, after: notice ? () => Alert.alert('Set a password', notice) : undefined };
        } catch (cause) {
          const failure = verifyFailure(cause);
          clearCodeRef.current = failure.clearCode;
          return { ok: false, message: failure.message };
        }
      },
      // A wrong or expired code is cleared, so the partner can type the new one straight away.
      onError: text => { if (clearCodeRef.current) setCode(''); fail(text || GENERIC); },
    });
  };

  const resend = async () => {
    if (sendingRef.current || cooldown > 0 || isBusy() || !ready()) return;
    if (!validEmail(email)) return fail('Go back and enter your email again.');
    sendingRef.current = true; setSending(true); setMessage(null);
    try {
      await requestEmailCode(email);
      setCooldown(RESEND_SECONDS);
      // The old code no longer works.
      setCode('');
      const text = resentMessage(record?.expiresInMinutes);
      setMessage({ text, tone: 'info' });
      void AccessibilityInfo.announceForAccessibility(text);
    } catch (cause) {
      // Keystone refuses during its cooldown (429), and the route limit says for how long (Retry-After): the wait starts again here too.
      const failure = resendFailure(cause);
      if (failure.cooldown) setCooldown(failure.cooldown);
      fail(failure.message);
    } finally { sendingRef.current = false; setSending(false); }
  };

  return (
    <Screen
      chromeOpacity={fade}
      scrollRef={scrollRef}
      header={{ kind: 'back', backLabel: 'Back', onBack: goBack, title: 'Verify your email', sub: codeStepSubtitle(email, record) }}
      footer={<Button testID="verify-submit" label="Verify email" onPress={submit} disabled={sending} />}
    >
      <FormLogo logo={logo} />
      <Animated.View style={{ opacity: fade }}>
        <FormMessage message={message?.text} tone={message?.tone} />
        <OtpBoxes testID="verify-code" value={code} onChange={value => { setCode(value); if (message?.tone === 'bad') setMessage(null); }} autoFocus />
        {/* Inside the entrance fade, as on the sign-in screen. */}
        <Button label={cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'} variant="ghost" block={false} busy={sending}
          disabled={cooldown > 0 || sending} onPress={() => void resend()} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
      </Animated.View>
    </Screen>
  );
}
