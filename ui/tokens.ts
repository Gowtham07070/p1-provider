// Design tokens for Keystone Partner, taken from Keystone-Partner-Design-v2.html.
// Same system as the customer app with the partner teal identity; gold stays the accent.
import type { TextStyle } from 'react-native';

const light = {
  foundation: '#F4FAF9',
  surface: '#FFFFFF',
  raised: '#FFFFFF',
  subtle: '#E6F0EF',
  sunken: '#DBE8E7',
  ink: '#182E30',
  secondary: '#5A6F73',
  tertiary: '#8CA0A2',
  separator: '#DFE9E8',
  action: '#147A7E',
  onAction: '#FFFFFF',
  link: '#0F6E72',
  tint: '#E5F3F2',
  press: '#D3EBE9',
  success: '#2F7A4E',
  successBg: '#E3F1E8',
  warning: '#8A5A00',
  warningBg: '#FBF0DA',
  danger: '#B42335',
  dangerBg: '#FBE5E8',
  infoBg: '#E8F3F2',
  gold: '#D5AC68',
  brandGradient: ['#0E4C4F', '#147A7E'] as readonly [string, string],
  buttonFace: ['#0F5E62', '#16878B'] as readonly [string, string],
  buttonEdge: '#073235',
  buttonGlow: 'rgba(10,70,74,0.45)',
  secondaryEdge: '#BCDAD7',
  bubble: '#0F5E62',
  badge: '#E0364A',
  scrim: 'rgba(8,24,26,0.38)',
};

const dark: typeof light = {
  foundation: '#0F1D1E',
  surface: '#162B2D',
  raised: '#1E3739',
  subtle: '#1D3436',
  sunken: '#132527',
  ink: '#ECF8F6',
  secondary: '#ACC7C4',
  tertiary: '#7E9A98',
  separator: '#2A4547',
  action: '#16878B',
  onAction: '#FFFFFF',
  link: '#6BD5D1',
  tint: '#1F3C3E',
  press: '#284A4C',
  success: '#8FD1A6',
  successBg: '#1F3328',
  warning: '#F0C46E',
  warningBg: '#3A2E16',
  danger: '#FF9AA6',
  dangerBg: '#3E1C23',
  infoBg: '#1B3436',
  gold: '#D5AC68',
  brandGradient: ['#0B3A3D', '#14666A'] as readonly [string, string],
  buttonFace: ['#0F6266', '#1A9195'] as readonly [string, string],
  buttonEdge: '#021718',
  buttonGlow: 'rgba(0,0,0,0.6)',
  secondaryEdge: '#2E5557',
  bubble: '#11666A',
  badge: '#E0364A',
  scrim: 'rgba(0,0,0,0.55)',
};

export const tokens = { light, dark };
export type Tokens = typeof light;

/** CSS 120° gradient expressed for expo-linear-gradient. */
export const GRADIENT_120 = { start: { x: 0.07, y: 0.25 }, end: { x: 0.93, y: 0.75 } } as const;

export const radius = { hero: 24, group: 18, control: 12, button: 14, buttonSm: 11, chip: 999, sheet: 28 } as const;
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/** One type scale: 32 large title, 20 section, 17 headline, 16 body, 14 secondary, 13 footnote, 12 caption. */
export const type = {
  largeTitle: { fontSize: 32, lineHeight: 36, fontWeight: '700', letterSpacing: -0.9 },
  title: { fontSize: 26, lineHeight: 31, fontWeight: '700', letterSpacing: -0.6 },
  greeting: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8 },
  section: { fontSize: 20, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  sub: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  foot: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  button: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  buttonSm: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
  money: { fontVariant: ['tabular-nums'], fontWeight: '600', letterSpacing: -0.2 },
} satisfies Record<string, TextStyle>;

export const motion = { press: 120, screen: 280, launchHold: 700, launchGlide: 700, fade: 450 } as const;

/** Minimum touch target in points. */
export const HIT = 44;
