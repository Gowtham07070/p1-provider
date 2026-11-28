import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, Logo, useTokens } from '@/ui';

/** Public welcome (v2 "Launch"). The words settle in once; the logo stays put. */
export default function Welcome() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!live) return;
      if (reduced) fade.setValue(1);
      else Animated.timing(fade, { toValue: 1, delay: 50, duration: 450, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
    }).catch(() => fade.setValue(1));
    return () => { live = false; fade.stopAnimation(); };
  }, [fade]);
  const settle = { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };

  return (
    <View style={[styles.root, { backgroundColor: t.foundation, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) + 22 }]}>
      <View style={styles.mark}>
        <View style={[styles.logo, { shadowColor: t.isDark ? '#000' : '#0F5457' }]}>
          <Logo size={112} rounded={26} />
        </View>
        <Animated.Text accessibilityRole="header" style={[styles.h1, { color: t.ink }, settle]}>Grow your event business</Animated.Text>
        <Animated.Text style={[styles.p, { color: t.secondary }, settle]}>
          Get event leads from customers near you, send quotes and get paid, all from one app.
        </Animated.Text>
        <Animated.View style={[styles.trust, settle]}>
          <View style={styles.trustItem}><Icon name="users" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Customers in Bengaluru</Text></View>
          <View style={styles.trustItem}><Icon name="lock" size={16} color={t.link} /><Text style={[styles.trustText, { color: t.secondary }]}>Advances paid online</Text></View>
        </Animated.View>
      </View>
      <Animated.View style={[styles.acts, settle]}>
        <Button label="Become a partner" onPress={() => router.push('/(auth)/register')} />
        <Button label="Sign in" variant="secondary" onPress={() => router.push('/(auth)/login')} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  mark: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { borderRadius: 26, shadowOpacity: 0.22, shadowRadius: 15, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  h1: { fontSize: 32, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9, textAlign: 'center', marginTop: 28 },
  p: { fontSize: 17, lineHeight: 25, textAlign: 'center', marginTop: 10, maxWidth: 300 },
  trust: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 22 },
  trustItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { fontSize: 13 },
  acts: { gap: 10 },
});
