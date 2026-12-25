import { LinearGradient } from 'expo-linear-gradient';
import { useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { pressFeedback } from './haptics';
import { reduceMotion } from './motion';
import { Icon, type IconName } from './Icon';
import { GRADIENT_120, radius, type } from './tokens';
import { useTokens } from './useTokens';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light' | 'outlineLight';
type Props = {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: 'md' | 'sm';
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /** Stretch to the parent's width (default true for md). */
  block?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * Raised 3D button from the v2 design: a teal 120° face sitting on a deep teal edge.
 * The face sinks onto the edge while pressed (quickly in, with a small spring back out, on the native driver so it never stutters) and
 * primary and destructive buttons give a light haptic press. Secondary buttons use the light tint with a soft edge.
 */
export function Button({ label, onPress, variant = 'primary', size = 'md', icon, busy = false, disabled = false, block, accessibilityHint, style, testID }: Props) {
  const t = useTokens();
  const sm = size === 'sm';
  const h = variant === 'ghost' ? (sm ? 36 : 44) : sm ? 38 : 52;
  const raised = variant === 'primary' || variant === 'secondary' || variant === 'light';
  const edge = raised ? (sm ? 3 : 4) : 0;
  const r = sm ? radius.buttonSm : radius.button;
  const inactive = disabled || busy;
  // A disabled raised button is drawn flat: one solid muted face in the same place as an active button's face (so a disabled button
  // lines up with an active one beside it), with no edge, glow or see-through layers. (Fading the whole 3D button let the edge and
  // glow show through the face.)
  const flat = disabled && !busy && raised;
  const fullWidth = block ?? !sm;
  const sinkAnim = useRef(new Animated.Value(0)).current;
  const travel = raised ? edge - 1 : 0;
  const sinkTo = (down: boolean) => {
    if (!raised || inactive) return;
    if (reduceMotion()) { sinkAnim.setValue(down ? 1 : 0); return; }
    (down
      ? Animated.timing(sinkAnim, { toValue: 1, duration: 60, easing: Easing.out(Easing.quad), useNativeDriver: true })
      : Animated.spring(sinkAnim, { toValue: 0, speed: 26, bounciness: 7, useNativeDriver: true })).start();
  };
  const handlePress = () => {
    if (variant === 'primary' || variant === 'danger') pressFeedback();
    onPress?.();
  };

  const labelColor =
    variant === 'primary' ? t.onAction :
    variant === 'secondary' ? t.link :
    variant === 'ghost' ? t.link :
    variant === 'danger' ? t.danger :
    variant === 'light' ? '#0E4C4F' : '#FFFFFF';
  const contentColor = flat ? t.tertiary : labelColor;
  const edgeColor = variant === 'primary' ? t.buttonEdge : variant === 'secondary' ? t.secondaryEdge : 'rgba(4,40,42,0.55)';

  return (
    <Pressable
      testID={testID}
      onPress={onPress ? handlePress : undefined}
      onPressIn={() => sinkTo(true)}
      onPressOut={() => sinkTo(false)}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy }}
      hitSlop={h < 44 ? { top: (44 - h) / 2, bottom: (44 - h) / 2 } : undefined}
      style={[{ height: h + edge, alignSelf: fullWidth ? 'stretch' : 'flex-start', opacity: disabled && !flat ? 0.42 : 1 }, style]}
    >
      {({ pressed }) => {
        const content = (
          <View style={[styles.row, { paddingHorizontal: sm ? 14 : 18 }]}>
            {busy ? <ActivityIndicator size="small" color={labelColor} /> : icon ? <Icon name={icon} size={sm ? 18 : 20} color={contentColor} /> : null}
            <Text numberOfLines={1} style={[sm ? type.buttonSm : type.button, { color: contentColor }, variant === 'ghost' && !sm ? { fontSize: 16 } : null]}>{label}</Text>
          </View>
        );
        // The face stays in normal flow so a button that is not full width still takes its label's width.
        const faceStyle: StyleProp<ViewStyle> = { height: h, borderRadius: r, overflow: 'hidden' };
        const sinking = { transform: [{ translateY: sinkAnim.interpolate({ inputRange: [0, 1], outputRange: [0, travel] }) }] };
        if (flat) {
          return (
            <View style={[faceStyle, { backgroundColor: t.disabledFace, borderWidth: 1, borderColor: t.separator }]}>{content}</View>
          );
        }
        return (
          <>
            {raised ? (
              <View
                style={[
                  styles.edge,
                  { top: edge, height: h, borderRadius: r, backgroundColor: edgeColor },
                  variant === 'primary' && !pressed ? shadow(t.buttonGlow) : null,
                ]}
              />
            ) : null}
            <Animated.View style={sinking}>
            {variant === 'primary' ? (
              <LinearGradient colors={t.buttonFace} start={GRADIENT_120.start} end={GRADIENT_120.end} style={faceStyle}>
                <View style={styles.highlight} />
                {content}
              </LinearGradient>
            ) : (
              <View
                style={[
                  faceStyle,
                  variant === 'secondary' && { backgroundColor: t.tint },
                  variant === 'light' && { backgroundColor: '#FFFFFF' },
                  variant === 'danger' && { borderWidth: 1, borderColor: t.separator },
                  variant === 'outlineLight' && { borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
                  variant === 'ghost' && pressed && { opacity: 0.6 },
                ]}
              >
                {content}
              </View>
            )}
            </Animated.View>
          </>
        );
      }}
    </Pressable>
  );
}

const shadow = (color: string): ViewStyle =>
  Platform.select<ViewStyle>({
    ios: { shadowColor: color, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } },
    android: { elevation: 3 },
    default: { boxShadow: `0 10px 16px -8px ${color}` } as ViewStyle,
  }) ?? {};

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  edge: { position: 'absolute', left: 0, right: 0 },
  highlight: { position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
});
