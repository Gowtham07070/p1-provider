import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, useTokens } from '@/ui';
import { MotionLogo, motionReduced, useAuthMotion, useLogoArrival } from '@/ui/AuthMotion';

/**
 * Public welcome (v2 "Launch"). The words settle in once. Opening Sign in or Become a partner
 * carries the logo across; coming back carries it home.
 */
export default function Welcome() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { busy, measure, setPending } = useAuthMotion();
  const fade = useRef(new Animated.Value(0)).current;
  const arrival = useLogoArrival('welcome', 'back', fade, { delay: 240, duration: 420 });
  const leaving = useRef(false);

  useEffect(() => {
    if (motionReduced()) { fade.setValue(1); return; }
    Animated.timing(fade, { toValue: 1, delay: 50, duration: 450, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: true }).start();
    return () => fade.stopAnimation();
  }, [fade]);

  // Returning from a form: glide the logo back from where the form left it.
  useFocusEffect(useCallback(() => { leaving.current = false; void arrival.run(); }, [arrival.run]));

  const open = async (href: '/(auth)/register' | '/(auth)/login') => {
    if (leaving.current || busy) return;
    leaving.current = true;
    const from = await measure('welcome');
    setPending(from ? { from, dir: 'forward' } : null);
    router.push(href);
  };

  const settle = { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };

  return (
    <View style={[styles.root, { backgroundColor: t.foundation, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={styles.mark}>
        <Animated.View style={[styles.logo, { boxShadow: t.isDark ? '0px 14px 30px rgba(0,0,0,0.4)' : '0px 14px 30px rgba(15,84,87,0.28)' }, arrival.style]}>
          <MotionLogo slot="welcome" size={112} rounded={26} />
        </Animated.View>
        <Animated.Text accessibilityRole="header" style={[styles.h1, { color: t.ink }, settle]}>Grow your event business</Animated.Text>
        <Animated.View style={[styles.trust, settle]}>
          <View style={styles.trustItem}><Icon name="users" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Customers in Bengaluru</Text></View>
          <View style={styles.trustItem}><Icon name="lock" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Advances paid online</Text></View>
        </Animated.View>
      </View>
      <Animated.View style={[styles.acts, settle]}>
        <Button label="Become a partner" onPress={() => void open('/(auth)/register')} />
        <Button label="Sign in" variant="secondary" onPress={() => void open('/(auth)/login')} />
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
