import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { GRADIENT_120, radius, shadow, type } from './tokens';
import { useTokens } from './useTokens';

const LOGO = require('@/assets/keystone-provider-logo.png');

export function Logo({ size, rounded, onLoad }: { size: number; rounded?: number; onLoad?: () => void }) {
  const t = useTokens();
  return (
    <Image
      source={LOGO}
      style={{ width: size, height: size, borderRadius: rounded ?? size * 0.23 }}
      contentFit="contain"
      cachePolicy="memory-disk"
      transition={0}
      onLoad={onLoad}
      accessibilityLabel="Keystone Partner"
    />
  );
}

type TicketStat = { label: string; value: string };
type TicketProps = { day: string; month: string; weekday: string; title: string; place: string; area: string; stats: TicketStat[]; actions?: ReactNode };

/**
 * The event ticket: the one brand surface per screen. 120° teal gradient, gold date,
 * a perforated tear line and up to three facts.
 */
export function Ticket({ day, month, weekday, title, place, area, stats, actions }: TicketProps) {
  const t = useTokens();
  return (
    <View style={{ borderRadius: radius.hero, boxShadow: shadow(t.elevRaised) }}>
    <LinearGradient colors={t.brandGradient} start={GRADIENT_120.start} end={GRADIENT_120.end} style={styles.ticket}>
      <Svg style={styles.arch} width={200} height={170} viewBox="0 0 200 170" pointerEvents="none">
        <Path d="M1 170 V100 A99 99 0 0 1 199 100 V170" stroke="rgba(213,172,104,0.28)" strokeWidth={1.5} fill="none" />
      </Svg>
      <View style={styles.when}>
        <View style={styles.date} accessible accessibilityLabel={`${weekday} ${day} ${month}`}>
          <Text style={styles.dateDay}>{day}</Text>
          <Text style={styles.dateMon}>{month}, {weekday}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Text style={styles.where}>{place}{'\n'}{area}</Text>
        </View>
      </View>
      <View style={styles.perf}>
        <Svg height={2} width="100%" style={{ position: 'absolute', top: -1 }}>
          <Line x1="0" y1="1" x2="1000" y2="1" stroke="rgba(255,255,255,0.22)" strokeWidth={1.5} strokeDasharray="5 5" />
        </Svg>
        <View style={[styles.hole, { left: -10, backgroundColor: t.foundation }]} />
        <View style={[styles.hole, { right: -10, backgroundColor: t.foundation }]} />
      </View>
      <View style={styles.stats}>
        {stats.map(s => (
          <View key={s.label} style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.statLabel}>{s.label}</Text>
            <Text style={styles.statValue}>{s.value}</Text>
          </View>
        ))}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </LinearGradient>
    </View>
  );
}

/* Arch artwork: a gradient framed by the logo's arch with a simple line motif (no photos of people). */
const MOTIFS: Record<string, ReactNode> = {
  garland: <><Path d="M0 30 Q50 70 100 30 M0 55 Q50 95 100 55" /><Circle cx="20" cy="44" r="3" /><Circle cx="50" cy="50" r="3" /><Circle cx="80" cy="44" r="3" /><Circle cx="35" cy="70" r="3" /><Circle cx="65" cy="70" r="3" /><Path d="M50 50v18m-15 2v10m30-10v10" /></>,
  lamp: <><Path d="M50 40c6 8 6 16 0 22-6-6-6-14 0-22z" /><Path d="M32 70h36l-5 10H37z" /><Path d="M50 80v20M38 100h24" /></>,
  lights: <><Path d="M0 22 Q25 42 50 22 T100 22M0 48 Q25 68 50 48 T100 48" /><Circle cx="12" cy="30" r="2.2" /><Circle cx="25" cy="33" r="2.2" /><Circle cx="38" cy="30" r="2.2" /><Circle cx="62" cy="30" r="2.2" /><Circle cx="75" cy="33" r="2.2" /><Circle cx="88" cy="30" r="2.2" /><Circle cx="50" cy="48" r="2.2" /></>,
  table: <><Path d="M18 78h64M26 78l-6 22M74 78l6 22M38 78V66a12 12 0 0 1 24 0v12" /><Path d="M50 40v14M44 46h12" /><Circle cx="50" cy="35" r="4" /></>,
  hall: <><Path d="M14 100V52a36 36 0 0 1 72 0v48" /><Path d="M28 100V60a22 22 0 0 1 44 0v40" /><Path d="M50 18v8M8 100h84" /></>,
  camera: <><Path d="M30 52h40a6 6 0 0 1 6 6v24a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6V58a6 6 0 0 1 6-6z" /><Circle cx="50" cy="70" r="11" /><Path d="M40 52l4-7h12l4 7" /></>,
  plate: <><Circle cx="50" cy="68" r="22" /><Circle cx="50" cy="68" r="13" /><Path d="M18 50v36M15 50v10a3 3 0 0 0 6 0V50M84 50c-4 3-6 8-6 14h6v22" /></>,
};
export const ART = {
  rose: ['#F6D7CF', '#E59C8F', '#9E3E4F'],
  marigold: ['#FCE3A2', '#F0A63A', '#B5521D'],
  leaf: ['#DDE8C9', '#8EAE74', '#3F5F3A'],
  dusk: ['#E9D3E6', '#A578A2', '#4B2B52'],
  stone: ['#EFE6D8', '#C9B396', '#6E5A45'],
  sea: ['#D5E6EA', '#7FA9B4', '#2F5560'],
} as const;
export type ArtTone = keyof typeof ART;
export type Motif = keyof typeof MOTIFS;

export function Arch({ tone, motif, width, height, wide, style, children }: { tone: ArtTone; motif: Motif; width?: number | `${number}%`; height?: number; wide?: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const top = wide ? 200 : 999;
  return (
    <View accessibilityElementsHidden style={[{ width, height, aspectRatio: height ? undefined : 3 / 4, borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, overflow: 'hidden' }, style]}>
      <LinearGradient colors={ART[tone]} start={{ x: 0.35, y: 0 }} end={{ x: 0.65, y: 1 }} style={StyleSheet.absoluteFill} />
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" stroke="rgba(255,255,255,0.72)" strokeWidth={1.4} fill="none">
        {MOTIFS[motif]}
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ticket: { borderRadius: radius.hero, padding: 20, paddingBottom: 18, overflow: 'hidden' },
  arch: { position: 'absolute', right: -56, bottom: -20 },
  when: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  date: { width: 58, alignItems: 'center', borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.1)', paddingTop: 8, paddingBottom: 7, borderWidth: 1, borderColor: 'rgba(213,172,104,0.35)' },
  dateDay: { fontSize: 26, lineHeight: 28, fontWeight: '700', color: '#D5AC68', letterSpacing: -0.5 },
  dateMon: { fontSize: 12, marginTop: 3, color: 'rgba(255,255,255,0.85)' },
  title: { fontSize: 22, lineHeight: 26, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.5, marginTop: 2, marginBottom: 4 },
  where: { ...type.sub, color: 'rgba(255,255,255,0.82)' },
  perf: { height: 0, marginTop: 16, marginBottom: 14, marginHorizontal: -20 },
  hole: { position: 'absolute', top: -10, width: 20, height: 20, borderRadius: 10 },
  stats: { flexDirection: 'row', gap: 18 },
  statLabel: { fontSize: 12, color: 'rgba(255,255,255,0.72)' },
  statValue: { fontSize: 16, fontWeight: '600', color: '#FFFFFF', marginTop: 3, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
