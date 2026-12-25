import { router, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { Banner } from '@/ui';
import { MotionLogo, useAuthMotion } from '@/ui/AuthMotion';

/** Shared parts of the Sign in and Become a partner forms from the v2 design. */
export function useAuthForm() {
  const navigation = useNavigation();
  const { closeForm, contentFade, isBusy } = useAuthMotion();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const leaving = useRef(false);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/welcome'));

  // The header's Back and Android's back button carry the logo home.
  const goBack = useCallback(() => {
    if (isBusy() || leaving.current) return;
    leaving.current = true;
    closeForm(leave);
  }, [closeForm, isBusy]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => sub.remove();
  }, [goBack]);
  // Any other way out (the iOS swipe): hold the removal until the flight has started.
  useEffect(() => {
    type BeforeRemove = { preventDefault: () => void; data: { action: unknown } };
    const nav = navigation as unknown as { addListener: (event: 'beforeRemove', cb: (e: BeforeRemove) => void) => () => void; dispatch: (action: unknown) => void };
    return nav.addListener('beforeRemove', e => {
      if (leaving.current || isBusy()) return;
      // Swapped for another auth screen (for example the code step after Sign in): the logo has no home to fly to.
      if ((e.data.action as { type?: string } | null)?.type === 'REPLACE') { leaving.current = true; return; }
      e.preventDefault();
      leaving.current = true;
      closeForm(() => nav.dispatch(e.data.action));
    });
  }, [navigation, closeForm, isBusy]);

  const scrollToTop = useCallback(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), []);
  /** Swaps this form for another auth screen (for example Sign in from Become a partner), without carrying the logo home first. */
  const switchTo = useCallback((href: Href) => {
    if (isBusy() || leaving.current) return;
    leaving.current = true;
    router.replace(href);
  }, [isBusy]);
  return { fade: contentFade('form'), goBack, switchTo, scrollRef, scrollToTop };
}

export function FormLogo() {
  return (
    <View style={styles.logoRow}>
      <MotionLogo slot="form" size={84} rounded={20} />
    </View>
  );
}

/** The one place a form shows what went wrong, under the logo. */
export function FormMessage({ message, tone = 'bad', action }: { message?: ReactNode; tone?: 'bad' | 'info'; /** Buttons under the message, for example Sign in. */ action?: ReactNode }) {
  if (!message) return null;
  return <View accessibilityLiveRegion="polite"><Banner tone={tone === 'bad' ? 'bad' : 'brand'} icon={tone === 'bad' ? 'alert' : null} action={action}>{message}</Banner></View>;
}

/** The "verify your email" step for an account whose e-mailed code has not been entered yet (XAPP-0010). */
export const verifyEmailHref = (email: string): Href => ({ pathname: '/(auth)/verify-email', params: { email } }) as never;
/** Sign in, with the e-mail filled in. */
export const loginHref = (email?: string): Href => ({ pathname: '/(auth)/login', params: email ? { email } : {} }) as never;
/** Reset your password, with the e-mail filled in. The e-mailed link also activates an account whose code was never entered. */
export const forgotPasswordHref = (email?: string): Href => ({ pathname: '/(auth)/forgot-password', params: email ? { email } : {} }) as never;

export const EMAIL = /^\S+@\S+\.\S+$/;
export const validEmail = (value: string) => EMAIL.test(value.trim()) && value.trim().length <= 254;

const styles = StyleSheet.create({
  // The design's 10 px gap under the logo collapses into the first field's 16 px top margin.
  logoRow: { alignItems: 'center', marginTop: 4 },
});

/** Server messages read as sentences: "Invalid email or password" → "Invalid email or password." */
export const sentence = (text: string) => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
