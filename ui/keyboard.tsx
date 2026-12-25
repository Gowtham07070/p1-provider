import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { keyboardAvoidingBehavior, type KeyboardPlacement } from '@/services/keyboard-policy.mjs';

export { footerBottomPadding, hidesTabBarForKeyboard } from '@/services/keyboard-policy.mjs';

/** `behavior` for a KeyboardAvoidingView at this placement on the running platform. */
export function keyboardBehavior(placement: KeyboardPlacement) {
  return keyboardAvoidingBehavior(Platform.OS, placement);
}

/**
 * Wraps the navigator once, at the root of the app. On Android it lifts every screen above the
 * keyboard, which the edge-to-edge window no longer does by itself. On iOS it renders its children
 * unchanged, because each screen handles the keyboard there.
 */
export function KeyboardInsetRoot({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const behavior = keyboardBehavior('root');
  const backdrop = useKeyboardBackdrop();
  if (!behavior) return <>{children}</>;
  return <KeyboardAvoidingView behavior={behavior} style={[{ flex: 1 }, style, backdrop ? { backgroundColor: backdrop } : null]}>{children}</KeyboardAvoidingView>;
}

/**
 * While the keyboard opens or closes on Android, the root's own background shows for a moment in the space the keyboard is leaving.
 * A screen with a background of its own (the chat's wallpaper) sets its colour here while it is open, so that moment shows the same
 * colour instead of a white (or black) band.
 */
let backdropColor: string | null = null;
const backdropListeners = new Set<(color: string | null) => void>();
export function setKeyboardBackdrop(color: string | null) {
  backdropColor = color;
  backdropListeners.forEach(listener => listener(color));
}
function useKeyboardBackdrop() {
  const [color, setColor] = useState(backdropColor);
  useEffect(() => { backdropListeners.add(setColor); return () => { backdropListeners.delete(setColor); }; }, []);
  return color;
}

/** True while the on-screen keyboard is open. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return visible;
}
