import { NativeModules, Platform } from 'react-native';

/**
 * The Android side of the app's appearance (android/.../KeystoneAppearancePackage.kt), as in the customer app. Missing in Expo Go and on
 * iOS, where every call quietly does nothing.
 */
type AppearanceBridge = {
  initialPreference?: string;
  setPreference(preference: 'light' | 'dark' | 'system'): Promise<void>;
  setSystemNavigationBar?(dark: boolean, background: string): Promise<void>;
};
const bridge: AppearanceBridge | undefined = Platform.OS === 'android' ? NativeModules.KeystoneAppearance : undefined;

/** Colours Android's navigation bar (back / home / recent apps) to match the app. */
export function syncSystemNavigationBar(dark: boolean, background: string): void {
  void bridge?.setSystemNavigationBar?.(dark, background).catch(() => undefined);
}

// Writes are serialised, so quickly switching themes can never leave an older choice saved for the next launch.
let saved = bridge?.initialPreference;
let queue: Promise<void> = Promise.resolve();
/** Saves the choice as the app's own night mode, which Android uses for the splash and window background next launch. */
export function syncNativeTheme(preference: 'light' | 'dark' | 'system'): void {
  queue = queue.catch(() => undefined).then(async () => {
    if (!bridge || saved === preference) return;
    await bridge.setPreference(preference);
    saved = preference;
  }).catch(() => undefined);
}
