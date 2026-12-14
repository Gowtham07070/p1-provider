export type KeyboardPlacement = 'root' | 'screen' | 'modal';
export declare function keyboardAvoidingBehavior(platform: string, placement: KeyboardPlacement): 'padding' | undefined;
export declare function hidesTabBarForKeyboard(platform: string, keyboardVisible: boolean): boolean;
export declare function footerBottomPadding(input: { platform: string; keyboardVisible: boolean; safeBottom: number; minimum: number; compact: number }): number;
