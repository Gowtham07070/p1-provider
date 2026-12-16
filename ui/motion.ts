import { AccessibilityInfo } from 'react-native';

/**
 * Whether the phone asks for reduced motion, kept current. Animations that only decorate (button press, tab indicator) check this and
 * jump to their end state instead.
 */
let reduced = false;
void AccessibilityInfo.isReduceMotionEnabled().then(value => { reduced = value; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced = value; });
export const reduceMotion = () => reduced;
