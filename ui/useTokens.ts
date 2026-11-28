import { useMemo } from 'react';
import { useTheme } from '@/constants/theme';
import { tokens, type Tokens } from './tokens';

/** v2 tokens for the current appearance (light, dark or following the phone). */
export function useTokens(): Tokens & { isDark: boolean } {
  const { scheme } = useTheme();
  const isDark = scheme === 'dark';
  return useMemo(() => ({ ...tokens[isDark ? 'dark' : 'light'], isDark }), [isDark]);
}
