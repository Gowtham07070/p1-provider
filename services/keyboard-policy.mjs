// How each screen keeps text fields clear of the on-screen keyboard. Kept free of React so it can be
// tested with node --test.
//
// Android builds draw edge to edge (Expo SDK 54 and later), so the window no longer shrinks when the
// keyboard opens, whatever `softwareKeyboardLayoutMode` or `windowSoftInputMode` says. One
// keyboard-avoiding view at the root of the app makes room for the keyboard on every Android screen.
// Screen-level views therefore act on iOS only; on Android they would add the keyboard's height twice.
// A React Native `Modal` opens its own window on Android, outside that root, so a modal pads itself
// on both platforms.

/** @typedef {'root' | 'screen' | 'modal'} KeyboardPlacement */

/**
 * The `behavior` for a KeyboardAvoidingView at this placement, or undefined to leave it inert.
 * @param {string} platform Platform.OS
 * @param {KeyboardPlacement} placement
 * @returns {'padding' | undefined}
 */
export function keyboardAvoidingBehavior(platform, placement) {
  if (placement === 'root') return platform === 'android' ? 'padding' : undefined;
  if (placement === 'screen') return platform === 'ios' ? 'padding' : undefined;
  if (placement === 'modal') return platform === 'android' || platform === 'ios' ? 'padding' : undefined;
  return undefined;
}

/**
 * On Android the root view lifts the whole app above the keyboard, tab bar included. The tab bar
 * steps aside while the keyboard is open, so the screen keeps that room for the field being typed in.
 * @param {string} platform
 * @param {boolean} keyboardVisible
 */
export function hidesTabBarForKeyboard(platform, keyboardVisible) {
  return platform === 'android' && keyboardVisible === true;
}

/**
 * Bottom padding of a footer action bar. While the keyboard is open on Android the bar sits on the
 * keyboard, which already covers the home indicator, so the safe-area gap would only waste space.
 * @param {{ platform: string, keyboardVisible: boolean, safeBottom: number, minimum: number, compact: number }} input
 */
export function footerBottomPadding({ platform, keyboardVisible, safeBottom, minimum, compact }) {
  if (platform === 'android' && keyboardVisible) return compact;
  return Math.max(safeBottom, minimum);
}
