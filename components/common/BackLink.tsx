import { router } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '@/constants/theme';

/** Back link for list screens opened from Today. Falls back to Today when the screen was opened directly. */
export function BackLink({ label = 'Today' }: { label?: string }) {
  const { colors } = useTheme();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/dashboard' as never));
  return <Text accessibilityRole="button" accessibilityLabel={`Back to ${label}`} onPress={back} style={[styles.back, { color: colors.primary }]}>‹  {label}</Text>;
}
const styles = StyleSheet.create({ back: { minHeight: 44, textAlignVertical: 'center', fontWeight: '800', fontSize: 15, paddingTop: 10 } });
