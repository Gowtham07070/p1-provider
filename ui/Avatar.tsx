import { Text, View } from 'react-native';
import { hueIndex, initials } from '@/services/chat-view.mjs';
import { Icon, type IconName } from './Icon';

/** Avatar colours: strong enough for white initials on top (WCAG AA for large text). */
const AVATAR_BG = ['#0F6E72', '#B5531A', '#6B4BC4', '#2E7D32', '#AD2E6B', '#1E6FB0'];

/** A round avatar, WhatsApp style: initials on a colour of their own (always the same for the same chat), or a team's icon. */
export function Avatar({ label, icon, seed, size = 48 }: { label: string; icon?: IconName | null; seed: string; size?: number }) {
  const letters = initials(label);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: AVATAR_BG[hueIndex(seed)], alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {icon || !letters
        ? <Icon name={icon || 'chat'} size={size * 0.48} color="#FFFFFF" strokeWidth={2} />
        : <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: size * 0.38 }}>{letters}</Text>}
    </View>
  );
}
