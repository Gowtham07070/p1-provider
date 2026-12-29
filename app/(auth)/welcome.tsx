import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { verifyEmailHref } from '@/components/auth/AuthForm';
import { pendingIsFresh, type PendingSignUp } from '@/services/auth-flow.mjs';
import { pendingSignUp } from '@/services/pending-signup';
import { Button, Icon, useTokens } from '@/ui';
import { MotionLogo, motionReduced, useAuthMotion } from '@/ui/AuthMotion';

/**
 * Public welcome (v2 "Launch"). The words settle in once. Opening Sign in or Become a partner
 * carries the logo across; coming back carries it home.
 */
export default function Welcome() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { openForm, contentFade } = useAuthMotion();
  const launch = useRef(new Animated.Value(0)).current;
  // A sign-up on this phone still waiting for its code, under 24 hours old: offer to finish it (the restart lost nothing).
  const [pending, setPending] = useState<PendingSignUp | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void pendingSignUp.load().then(record => {
      if (!active) return;
      if (pendingIsFresh(record)) setPending(record);
      else { setPending(null); if (record) void pendingSignUp.clear(); }
    });
    return () => { active = false; };
  }, []));

  useEffect(() => {
    if (motionReduced()) { launch.setValue(1); return; }
    Animated.timing(launch, { toValue: 1, delay: 50, duration: 450, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
    return () => launch.stopAnimation();
  }, [launch]);

  // The subtitle under each form's title takes 1 line (Sign in) or 3 (Become a partner): a first guess at where the logo lands.
  const open = (href: '/(auth)/register' | '/(auth)/login') => openForm(() => router.push(href), href === '/(auth)/login' ? 1 : 3);
  const finish = (email: string) => openForm(() => router.push(verifyEmailHref(email)), 2);

  const fade = Animated.multiply(launch, contentFade('welcome'));
  const settle = { opacity: fade, transform: [{ translateY: launch.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };

  return (
    <View style={[styles.root, { backgroundColor: t.foundation, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 34) }]}>
      <View style={styles.mark}>
        <Animated.View style={[styles.logo, { boxShadow: t.isDark ? '0px 14px 30px rgba(0,0,0,0.4)' : '0px 14px 30px rgba(15,84,87,0.28)' }]}>
          <MotionLogo slot="welcome" size={112} rounded={26} />
        </Animated.View>
        <Animated.Text accessibilityRole="header" style={[styles.h1, { color: t.ink }, settle]}>Grow your event business</Animated.Text>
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
