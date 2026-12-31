import { router, useFocusEffect, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Animated, BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Banner } from '@/ui';
import { MotionLogo, authMotionRunning, keyboardClosed, rememberLogo, settledRect, useArrivingLogo } from '@/ui/AuthMotion';

/**
 * Shared parts of the Sign in and Become a partner forms from the v2 design. The form's logo arrives from the Launch logo and goes
 * back to it, as in the customer app (user/src/components/AuthFormLogo.tsx); the sign-in overlay borrows it.
 */
export function useAuthForm() {
  const navigation = useNavigation();
  const logo = useArrivingLogo('forward');
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const leaving = useRef(false);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/welcome'));
  // While the logo glides in, the form is still see-through: a second tap on Launch's button would land on this form's own button.
  const enteringUntil = useRef(logo.arriving ? Date.now() + 900 : 0);
  /** False while the form is still arriving (its logo gliding in, its fields fading in), so its buttons ignore stray taps. */
  const ready = useCallback(() => Date.now() >= enteringUntil.current && !authMotionRunning(), []);
  /**
   * Remembers where this logo is, then goes on the next frame: Launch has taken its start state and the bridge copy is drawn. With the
   * keyboard up the whole app is shorter on Android, so it closes first: measured then, Launch's logo would jump as the window grows back.
   */
  const handBack = useCallback((navigate: () => void) => {
    void (async () => {
      if (Platform.OS === 'android' && Keyboard.isVisible()) {
        Keyboard.dismiss();
        await keyboardClosed(1200);
        // Once this logo stops moving the window has its full height again; a frame more and Launch has measured itself in it.
        await settledRect(logo.measureNow);
        await new Promise<void>(done => requestAnimationFrame(() => done()));
      }
      const rect = await logo.measureNow();
      rememberLogo(rect, 'back');
      requestAnimationFrame(navigate);
    })();
  }, [logo.measureNow]);

  // The header's Back and Android's back button carry the logo home.
  const goBack = useCallback(() => {
    if (authMotionRunning() || leaving.current) return;
    leaving.current = true;
    handBack(leave);
  }, [handBack]);
  useFocusEffect(useCallback(() => {
    leaving.current = false;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!authMotionRunning()) goBack(); return true; });
    return () => sub.remove();
  }, [goBack]));
  // Any other way out (the iOS swipe): hold the removal until the logo has been handed back.
  useEffect(() => {
    type BeforeRemove = { preventDefault: () => void; data: { action: unknown } };
    const nav = navigation as unknown as { addListener: (event: 'beforeRemove', cb: (e: BeforeRemove) => void) => () => void; dispatch: (action: unknown) => void };
    return nav.addListener('beforeRemove', e => {
      if (leaving.current || authMotionRunning()) return;
      // Swapped for another auth screen (for example the code step after Sign in): the logo has no home to fly to.
      if ((e.data.action as { type?: string } | null)?.type === 'REPLACE') { leaving.current = true; return; }
      e.preventDefault();
      leaving.current = true;
      handBack(() => nav.dispatch(e.data.action));
    });
  }, [navigation, handBack]);

  const scrollToTop = useCallback(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), []);
  /** Swaps this form for another auth screen (for example Sign in from Become a partner), without carrying the logo home first. */
  const switchTo = useCallback((href: Href) => {
    if (!ready() || leaving.current) return;
    leaving.current = true;
    router.replace(href);
  }, [ready]);
  return { logo, fade: logo.reveal, ready, goBack, switchTo, scrollRef, scrollToTop };
}

/** The 84 pt logo at the top of a form (v2 `.native-form-logo`): it glides in from Launch, and the sign-in overlay starts from it. */
export function FormLogo({ logo }: { logo: ReturnType<typeof useAuthForm>['logo'] }) {
  return (
    <View style={styles.logoRow}>
      <Animated.View ref={logo.ref} collapsable={false} onLayout={logo.onLayout} style={logo.style}>
        <MotionLogo slot="form" size={84} rounded={20} />
      </Animated.View>
    </View>
  );
}

/** The one place a form shows what went wrong, under the logo. */
export function FormMessage({ message, tone = 'bad', action }: { message?: ReactNode; tone?: 'bad' | 'info'; /** Buttons under the message, for example Sign in. */ action?: ReactNode }) {
  if (!message) return null;
  // 10 pt under the logo, as the customer app's form banners.
  return <View accessibilityLiveRegion="polite" style={{ marginTop: 10 }}><Banner tone={tone === 'bad' ? 'bad' : 'brand'} icon={tone === 'bad' ? 'alert' : null} action={action}>{message}</Banner></View>;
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
