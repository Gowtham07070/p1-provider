import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { verifyEmailHref } from '@/components/auth/AuthForm';
import { pendingIsFresh, type PendingSignUp } from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { Button, Icon, Logo, useTokens } from '@/ui';
import { authMotionRunning, motionReduced, rememberLogo, useArrivingLogo } from '@/ui/AuthMotion';

/**
 * Public welcome (v2 "Launch"), moving as the customer app's does: the logo fades in from 1.285× and the words settle in once.
 * Opening Sign in or Become a partner hands the logo to the form; coming back, the form's logo glides home here.
 */
const fresh = (record: PendingSignUp | null) => (pendingIsFresh(record) ? record : null);

export default function Welcome() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // v2 "Replay welcome": the logo fades in from 1.285× (850 ms), then the words settle 10 pt upward (180 ms delay, 450 ms).
  const fade = useRef(new Animated.Value(0)).current;
  const logoIn = useRef(new Animated.Value(0)).current;
  // Coming back from a form, its logo glides back here (760 ms) and the words fade in.
  const shared = useArrivingLogo('back');
  // A sign-up on this phone still waiting for its code, under 24 hours old: offer to finish it (the restart lost nothing). Kept up to date
  // while a form covers this screen (a sign-up saves one), so its button is laid out before a Back glides the logo home: shown only
  // afterwards, it would move the centred logo mid-glide.
  const [pending, setPending] = useState<PendingSignUp | null>(() => fresh(pendingSignUp.peek()));
  useEffect(() => pendingSignUp.subscribe(record => setPending(fresh(record))), []);
  useEffect(() => {
    void pendingSignUp.load().then(record => { if (record && !pendingIsFresh(record)) void pendingSignUp.clear(); });
  }, []);
  const opening = useRef(false);
  useFocusEffect(useCallback(() => {
    opening.current = false;
    void shared.play();
  }, [shared.play]));

  useEffect(() => {
    // Mounted by a Back from a form (no Launch underneath to return to): the arriving logo is the entrance.
    if (shared.arriving || motionReduced()) { fade.setValue(1); logoIn.setValue(1); return; }
    Animated.parallel([
      Animated.timing(logoIn, { toValue: 1, duration: 850, easing: Easing.bezier(0.33, 0, 0.2, 1), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, delay: 180, duration: 450, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }),
    ]).start();
    return () => { fade.stopAnimation(); logoIn.stopAnimation(); };
  }, [fade, logoIn, shared.arriving]);

  /** Remembers where the logo is, then opens the form on the next frame, once the bridge copy is drawn over this logo. */
  const go = (navigate: () => void) => {
    if (opening.current || authMotionRunning()) return;
    opening.current = true;
    void shared.measureNow().then(rect => { rememberLogo(rect, 'forward'); requestAnimationFrame(navigate); });
  };
  const open = (href: '/(auth)/register' | '/(auth)/login') => go(() => router.push(href));
  const finish = (email: string) => go(() => router.push(verifyEmailHref(email)));

  // Built once: new animated nodes on a re-render would reset the words and the logo for a frame during a glide.
  const settle = useMemo(() => ({ opacity: Animated.multiply(fade, shared.reveal), transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }), [fade, shared.reveal]);
  const logoStyle = useMemo(() => ({ opacity: logoIn, transform: [{ scale: logoIn.interpolate({ inputRange: [0, 1], outputRange: [1.285, 1] }) }] }), [logoIn]);

  return (
    <View style={[styles.root, { backgroundColor: t.foundation, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 34) }]}>
      <View style={styles.mark}>
        <Animated.View ref={shared.ref} collapsable={false} onLayout={shared.onLayout} style={shared.style}>
          <Animated.View style={[styles.logo, { boxShadow: t.isDark ? '0px 14px 30px rgba(0,0,0,0.4)' : '0px 14px 30px rgba(15,84,87,0.28)' }, logoStyle]}>
            <Logo size={112} rounded={26} />
          </Animated.View>
        </Animated.View>
        <Animated.Text accessibilityRole="header" style={[styles.h1, { color: t.ink }, settle]}>Grow your business</Animated.Text>
        <Animated.View style={[styles.trust, settle]}>
          <View style={styles.trustItem}><Icon name="users" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Customers in Bengaluru</Text></View>
          <View style={styles.trustItem}><Icon name="lock" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Advances paid online</Text></View>
        </Animated.View>
      </View>
      <Animated.View style={[styles.acts, settle]}>
        <Button testID="welcome-join" label="Become a partner" onPress={() => open('/(auth)/register')} />
        <Button testID="welcome-sign-in" label="Sign in" variant="secondary" onPress={() => open('/(auth)/login')} />
        {pending ? <Button label={`Finish verifying ${pending.email}`} variant="ghost" icon="mail" onPress={() => finish(pending.email)} /> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  mark: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { borderRadius: 26 },
  h1: { fontSize: 32, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', marginTop: 28 },
  trust: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 22 },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { fontSize: 13 },
  acts: { gap: 10 },
});
