import Svg, { Path } from 'react-native-svg';
import { ICON_PATHS, type IconName } from './iconPaths';

export type { IconName };

type Props = { name: IconName; size?: number; color: string; strokeWidth?: number; filled?: boolean };

/** Stroke icon from the v2 design. Decorative by default; give the parent an accessibility label. */
export function Icon({ name, size = 22, color, strokeWidth = 1.7, filled = false }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={ICON_PATHS[name]} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill={filled ? color : 'none'} />
    </Svg>
  );
}
