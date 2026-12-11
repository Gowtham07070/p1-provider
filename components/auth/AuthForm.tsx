import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Animated, BackHandler, StyleSheet, View } from 'react-native';
import { Banner } from '@/ui';
import { MotionLogo, useAuthMotion, useLogoArrival } from '@/ui/AuthMotion';

/** Shared parts of the Sign in and Become a partner forms from the v2 design. */
export function useAuthForm() {
  const navigation = useNavigation();
  const { measure, setPending } = useAuthMotion();
  const fade = useRef(new Animated.Value(0)).current;
  const arrival = useLogoArrival('form', 'forward', fade, { delay: 500, duration: 280 });
  useEffect(() => { void arrival.run().then(played => { if (!played) fade.setValue(1); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving for the welcome screen (back button, gesture or hardware back): measure the logo first,
  // then let the screen go, so the welcome screen can glide it home.
  const { busy } = useAuthMotion();
  const busyRef = useRef(busy);
  const handingBack = useRef(false);
  busyRef.current = busy;
  useEffect(() => {
    type BeforeRemove = { preventDefault: () => void; data: { action: unknown } };
    const nav = navigation as unknown as { addListener: (event: 'beforeRemove', cb: (e: BeforeRemove) => void) => () => void; dispatch: (action: unknown) => void };
    let releasing = false;
    return nav.addListener('beforeRemove', e => {
      if (releasing || busyRef.current || handingBack.current) return;
      e.preventDefault();
      releasing = true;
      void measure('form').then(from => { setPending(from ? { from, dir: 'back' } : null); nav.dispatch(e.data.action); }, () => nav.dispatch(e.data.action));
    });
  }, [navigation, measure, setPending]);
  // The header's Back and Android's back button hand the logo over before leaving.
  const goBack = useCallback(() => {
    if (busyRef.current || handingBack.current) return;
    handingBack.current = true;
    void measure('form').then(from => {
      setPending(from ? { from, dir: 'back' } : null);
      if (router.canGoBack()) router.back(); else router.replace('/(auth)/welcome');
    }).finally(() => { handingBack.current = false; });
  }, [measure, setPending]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => sub.remove();
  }, [goBack]);
  return { fade, logoStyle: arrival.style, goBack };
}

export function FormLogo({ style }: { style: object }) {
  return (
    <View style={styles.logoRow}>
      <Animated.View style={style}><MotionLogo slot="form" size={84} rounded={20} /></Animated.View>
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
