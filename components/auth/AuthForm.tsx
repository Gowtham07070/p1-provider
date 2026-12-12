import { router, useNavigation } from 'expo-router';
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
      e.preventDefault();
      leaving.current = true;
      closeForm(() => nav.dispatch(e.data.action));
    });
  }, [navigation, closeForm, isBusy]);

  const scrollToTop = useCallback(() => scrollRef.current?.scrollTo({ y: 0, animated: false }), []);
  return { fade: contentFade('form'), goBack, scrollRef, scrollToTop };
}

export function FormLogo() {
  return (
    <View style={styles.logoRow}>
      <MotionLogo slot="form" size={84} rounded={20} />
    </View>
  );
}

/** The one place a form shows what went wrong, under the logo. */
export function FormMessage({ message, tone = 'bad' }: { message?: ReactNode; tone?: 'bad' | 'info' }) {
  if (!message) return null;
  return <View accessibilityLiveRegion="polite"><Banner tone={tone === 'bad' ? 'bad' : 'brand'} icon={tone === 'bad' ? 'alert' : null}>{message}</Banner></View>;
}

export const EMAIL = /^\S+@\S+\.\S+$/;
export const validEmail = (value: string) => EMAIL.test(value.trim()) && value.trim().length <= 254;

const styles = StyleSheet.create({
  // The design's 10 px gap under the logo collapses into the first field's 16 px top margin.
  logoRow: { alignItems: 'center', marginTop: 4 },
});

/** Server messages read as sentences: "Invalid email or password" → "Invalid email or password." */
export const sentence = (text: string) => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
