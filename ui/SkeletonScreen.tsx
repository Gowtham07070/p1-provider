import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Skeleton } from './Feedback';
import { FadeIn, useLoadGate } from './Loadable';
import { useTokens } from './useTokens';

export type SkeletonVariant = 'list' | 'detail' | 'form' | 'chat' | 'blank';

/**
 * A whole loading screen drawn as the shape of what is coming, instead of a spinner: a list of cards, a detail page, a form, a chat,
 * or (for the moment the session is read, which the launch splash already covers) just the app background. Screen readers hear `label`.
 */
export function SkeletonScreen({ variant = 'list', label = 'Loading…' }: { variant?: SkeletonVariant; label?: string }) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // A quick load shows only the background; a slower one fades the placeholders in, never popping them up for a blink.
  const phase = useLoadGate(true);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      style={[styles.screen, { backgroundColor: t.foundation, paddingTop: insets.top + 12 }]}>
      {variant === 'blank' || phase !== 'skeleton' ? null : (
        <FadeIn duration={180} style={{ flex: 1 }}>
          <Heading />
          {variant === 'list' ? <List /> : variant === 'detail' ? <Detail /> : variant === 'form' ? <Form /> : variant === 'chat' ? <Chat bottom={insets.bottom} /> : null}
        </FadeIn>
      )}
    </View>
  );
}

function Heading() {
  return (
    <View style={{ gap: 10, marginBottom: 22 }}>
      <Skeleton width={72} height={16} radius={8} />
      <Skeleton width="58%" height={30} radius={10} />
      <Skeleton width="86%" height={14} />
    </View>
  );
}

function CardShell({ children }: { children: React.ReactNode }) {
  const t = useTokens();
  return <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.separator }]}>{children}</View>;
}

function List() {
  return (
    <View style={{ gap: 12 }}>
      <Skeleton height={46} radius={14} style={{ marginBottom: 6 }} />
      {[0.62, 0.48, 0.7, 0.55, 0.6].map((w, i) => (
        <CardShell key={i}>
          <View style={styles.row}>
            <Skeleton width={44} height={44} radius={12} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width={`${Math.round(w * 100)}%`} height={16} />
              <Skeleton width="42%" height={12} />
            </View>
            <Skeleton width={46} height={12} />
          </View>
        </CardShell>
      ))}
    </View>
  );
}

function Detail() {
  return (
    <View style={{ gap: 14 }}>
      <CardShell>
        <View style={{ gap: 10 }}>
          <Skeleton width={84} height={22} radius={11} />
          <Skeleton width="70%" height={20} />
          <Skeleton width="92%" height={14} />
          <Skeleton width="80%" height={14} />
        </View>
      </CardShell>
      <CardShell>
        <View style={{ gap: 16 }}>
          {[0.5, 0.35, 0.6, 0.42].map((w, i) => (
            <View key={i} style={[styles.row, { justifyContent: 'space-between' }]}>
              <Skeleton width="30%" height={13} />
              <Skeleton width={`${Math.round(w * 100)}%`} height={13} />
            </View>
          ))}
        </View>
      </CardShell>
      <Skeleton height={56} radius={16} style={{ marginTop: 6 }} />
    </View>
  );
}

function Form() {
  return (
    <View style={{ gap: 18 }}>
      {[0.32, 0.26, 0.38, 0.22].map((w, i) => (
        <View key={i} style={{ gap: 8 }}>
          <Skeleton width={`${Math.round(w * 100)}%`} height={13} />
          <Skeleton height={i === 1 ? 96 : 50} radius={14} />
        </View>
      ))}
      <Skeleton height={56} radius={16} style={{ marginTop: 8 }} />
    </View>
  );
}

function Chat({ bottom }: { bottom: number }) {
  const bubbles: [side: 'left' | 'right', width: number, height: number][] = [
    ['left', 0.62, 44], ['left', 0.4, 36], ['right', 0.55, 44], ['left', 0.7, 60], ['right', 0.38, 36], ['right', 0.6, 44],
  ];
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, gap: 10 }}>
        {bubbles.map(([side, w, h], i) => (
          <Skeleton key={i} width={`${Math.round(w * 100)}%`} height={h} radius={18} style={{ alignSelf: side === 'left' ? 'flex-start' : 'flex-end' }} />
        ))}
      </View>
      <Skeleton height={48} radius={24} style={{ marginBottom: Math.max(bottom, 16) }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  card: { borderRadius: 16, borderWidth: 1, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
