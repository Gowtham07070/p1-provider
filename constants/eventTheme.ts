export { palettes, radius, spacing, typography, useTheme } from './theme';
import { palettes } from './theme';
/** @deprecated Event components should consume useTheme; retained during screen migration. */
export const eventTheme={...palettes.light,light:palettes.light.background,dark:palettes.dark.background,card:palettes.light.surface,muted:palettes.light.secondary};
