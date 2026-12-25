// Design tokens for Keystone Partner, taken from Keystone-Partner-Design-v2.html.
// Same system as the customer app with the partner teal identity; gold stays the accent.
import type { TextStyle } from 'react-native';

const light = {
  foundation: '#FFFFFF',
  surface: '#FFFFFF',
  raised: '#FFFFFF',
  subtle: '#E8F2F1',
  sunken: '#DDEBEA',
  ink: '#18181B',
  secondary: '#52525B',
  // Faint text (inactive tabs, placeholders, chevrons, row hints): dark enough to read on white (5.3:1).
  tertiary: '#6B6B74',
  separator: '#D9E9E7',
  action: '#147A7E',
  onAction: '#FFFFFF',
  link: '#0F6E72',
  /** Text or icons drawn on a `link`-coloured fill (an avatar, a count): white on the deep light-mode teal. */
  onLink: '#FFFFFF',
  /** The outline of tappable controls such as filter chips: firmer than the soft divider colour so each option is easy to see. */
  controlEdge: '#B5CECB',
  tint: '#E5F3F2',
  press: '#E3F0EE',
  success: '#2C754B',
  successBg: '#E3F1E8',
  warning: '#8A5A00',
  warningBg: '#FBF0DA',
  danger: '#B42335',
  dangerBg: '#FBE5E8',
  infoBg: '#E8F3F2',
  gold: '#D5AC68',
  brandGradient: ['#0E4C4F', '#147A7E'] as readonly [string, string],
  buttonFace: ['#0F5E62', '#147E82'] as readonly [string, string],
  buttonEdge: '#073235',
  buttonGlow: 'rgba(10,70,74,0.45)',
  // Light mode: a plain white page with white cards. Each card has a sharp, thin teal line for its edge and a gentle shadow below;
  // the tab bar has no line, only a faint shadow above it.
  // A crisp 1 px edge (same in both themes, so switching themes never moves anything).
  hairline: 1,
  edge: 'rgba(15,110,114,0.24)',
  edgeRaised: 'rgba(15,110,114,0.28)',
  elevCard: '0px 1px 2px 0px rgba(17,61,63,0.05), 0px 8px 20px -10px rgba(17,61,63,0.14)',
  elevRaised: '0px 2px 4px 0px rgba(17,61,63,0.06), 0px 16px 30px -12px rgba(17,61,63,0.20)',
  elevTile: '0px 6px 14px -4px rgba(15,94,98,0.45)',
  elevTabBar: '0px -6px 18px -10px rgba(17,61,63,0.14)',
  /** A faint wash at the top of each page, fading into the page colour, so the page has a light source. */
  pageWash: ['#FFFFFF', '#FFFFFF'] as readonly [string, string],
  /** The segmented switch: its track and the thumb that slides on it (light keeps the original white-on-grey look). */
  segTrack: '#E8F2F1',
  segThumb: '#FFFFFF',
  segThumbEdge: 'rgba(15,110,114,0.14)',
  secondaryEdge: '#BCDAD7',
  /** The flat face of a button that cannot be pressed yet: neutral grey, so it never looks like a working light-teal button. */
  disabledFace: '#F1F1F3',
  bubble: '#0F5E62',
  // Darkened a touch so white badge numbers pass contrast (4.7:1).
  badge: '#D93046',
  scrim: 'rgba(8,24,26,0.38)',
};

const dark: typeof light = {
  foundation: '#000000',
  // Dark mode is neutral black (no green tint): a true-black page with grey cards lifted well clear of it (a shadow cannot show on black,
  // so the lift and a light edge carry every card); teal stays the accent.
  surface: '#202024',
  raised: '#29292E',
  subtle: '#323237',
  sunken: '#0E0E10',
  ink: '#F4F4F5',
  secondary: '#B3B3B8',
  // Lifted so faint text (inactive tabs, placeholders, chevrons) stays readable on the lighter cards (5.0:1).
  tertiary: '#8E8E93',
  separator: '#3A3A40',
  action: '#16878B',
  onAction: '#FFFFFF',
  link: '#6BD5D1',
  // The dark-mode teal is light, so text on it is dark (9.9:1); white on it was nearly invisible.
  onLink: '#000000',
  controlEdge: '#4A4A50',
  tint: '#173836',
  press: '#323237',
  success: '#8FD1A6',
  successBg: '#1F3328',
  warning: '#F0C46E',
  warningBg: '#3A2E16',
  danger: '#FF9AA6',
  dangerBg: '#3E1C23',
  infoBg: '#122A2A',
  gold: '#D5AC68',
  brandGradient: ['#0B3A3D', '#14666A'] as readonly [string, string],
  buttonFace: ['#0F6266', '#157F83'] as readonly [string, string],
  buttonEdge: '#021718',
  buttonGlow: 'rgba(0,0,0,0.6)',
  // Depth (dark mode, option B "light hairline + deep shadow"): a faint light edge catches every surface and a deep black shadow sits
  // under it, the dark twin of the light-mode style. The hairline has the same width as in light mode, so switching never moves the page.
  hairline: 1,
  edge: 'rgba(255,255,255,0.20)',
  edgeRaised: 'rgba(255,255,255,0.24)',
  elevCard: '0px 2px 4px rgba(0,0,0,0.3), 0px 12px 28px -10px rgba(0,0,0,0.7)',
  elevRaised: '0px 2px 6px rgba(0,0,0,0.4), 0px 22px 40px -12px rgba(0,0,0,0.75)',
  elevTile: '0px 6px 14px -4px rgba(0,0,0,0.55)',
  elevTabBar: '0px -10px 26px -8px rgba(0,0,0,0.65)',
  /** No wash in dark mode: the page stays pure black. */
  pageWash: ['#000000', '#000000'] as readonly [string, string],
  // A deep track with a clearly lighter thumb and a faint light edge: on a dark page a shadow cannot carry the thumb.
  segTrack: '#202024',
  segThumb: '#55555D',
  segThumbEdge: 'rgba(255,255,255,0.14)',
  secondaryEdge: '#3A3A40',
  disabledFace: '#2A2A2E',
  bubble: '#11666A',
  badge: '#D93046',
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

/** A depth token as a style value: dark mode's 'none' becomes no shadow at all. */
export const shadow = (value: string) => (value === 'none' ? undefined : value);

export const motion = { press: 120, screen: 280, launchHold: 700, launchGlide: 700, fade: 450 } as const;

/** Minimum touch target in points. */
export const HIT = 44;
