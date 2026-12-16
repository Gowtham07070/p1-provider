import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Touch feedback, used sparingly: a tick when the tab changes and a light press on primary and destructive buttons. Nothing else
 * buzzes, so the feedback keeps its meaning.
 *
 * Android uses the system's own haptic constants (performHapticFeedback): they follow the phone's "touch feedback" setting and need no
 * vibration permission. Clock tick and virtual key exist on every Android version. Feedback is a nicety: a failure is ignored.
 */
const ignore = () => undefined;

/** A light tick: the selection changed (a different tab). */
export function selectionTick(): void {
  try {
    (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick) : Haptics.selectionAsync()).catch(ignore);
  } catch { /* no haptics on this device */ }
}

/** A light press: a primary or destructive button was tapped. */
export function pressFeedback(): void {
  try {
    (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Virtual_Key) : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)).catch(ignore);
  } catch { /* no haptics on this device */ }
}
