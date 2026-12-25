import { router as expoRouter, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { bookings as bookingApi } from '@/services/client';
import { BOOKING_FILTERS, bookingId, bookingMatches, bookingStatus, bookingTitle, bookingTotal, bookingWhen, bookingWho, groupBookings, needsAnswer, respondByText } from '@/services/booking-view.mjs';
import type { Booking } from '@/services/types';
import { Banner, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, StateView, Tag, inr, type, useTokens, LoadError } from '@/ui';

const router = expoRouter as unknown as { push: (href: string) => void };
type Filter = (typeof BOOKING_FILTERS)[number][0];
const SECTIONS = [['answer', 'Needs your answer'], ['upcoming', 'Upcoming'], ['past', 'Past and closed']] as const;

/**
 * Bookings (v2), laid out like Leads: a search, one filter per group with its count, then the bookings grouped (needs your answer, with
 * the soonest deadline first; upcoming by date; past and closed, newest first). Data from GET /bookings, which returns only this
 * partner's bookings.
 */
export default function Bookings() {
  const t = useTokens();
  const { user } = useAuth();
  const [rows, setRows] = useState<Booking[]>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) return () => controller.abort();
    setError('');
    bookingApi.list({ signal: controller.signal })
      .then(list => { if (!controller.signal.aborted && owner === user?.id) setRows(list); })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(count => count + 1); };
  const all = useMemo(() => groupBookings(rows ?? []), [rows]);
  const groups = useMemo(() => groupBookings((rows ?? []).filter(booking => bookingMatches(booking, search))), [rows, search]);
  const counts: Record<Filter, number> = { ALL: groups.answer.length + groups.upcoming.length + groups.past.length, answer: groups.answer.length, upcoming: groups.upcoming.length, past: groups.past.length };
  const sections = SECTIONS.filter(([key]) => (filter === 'ALL' || filter === key) && groups[key].length);
  const filtered = filter !== 'ALL' || !!search.trim();
  const sub = !rows ? 'Booking requests customers sent you'
    : all.answer.length ? `${all.answer.length} ${all.answer.length === 1 ? 'request needs' : 'requests need'} your answer`
    : all.upcoming.length ? `${all.upcoming.length} upcoming` : 'Booking requests customers sent you';

  return (
    <Screen tabs header={{ kind: 'root', title: 'Bookings', sub, right: <NotificationBell filled />, icon: 'calendar' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Field label="Search bookings" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search name, place or status"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <View style={{ marginTop: 10 }}>
        <ChipRow>
          {BOOKING_FILTERS.map(([value, label]) => <Chip key={value} label={label} count={rows ? counts[value] : undefined} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!rows && !error} skeleton={
        <View accessibilityLabel="Loading your bookings" style={{ gap: 12, marginTop: 20 }}><Skeleton height={20} width="40%" /><Skeleton height={96} radius={18} /><Skeleton height={96} radius={18} /></View>
      }>{() => (
        !rows ? <LoadError title="Bookings didn’t load" error={error} onRetry={retry} />
        : <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {sections.length ? sections.map(([key, title]) => (
            <View key={key}>
              <SectionHeading title={title} trailing={String(groups[key].length)} />
              <Group>{groups[key].map(booking => <BookingRow key={bookingId(booking)!} booking={booking} />)}</Group>
            </View>
          )) : filtered && rows.length ? (
            <StateView icon="search" title="No matching bookings" body="Try another search, or pick a different group." actionLabel="Clear search and filters" onAction={() => { setFilter('ALL'); setSearch(''); }} />
          ) : (
            <StateView icon="calendar" title="No bookings yet"
              body="When a customer picks your quote and asks to book you, the request shows here for you to accept or decline."
              actionLabel="Open leads" onAction={() => router.push('/(tabs)/enquiries')} />
          )}
        </>)}</Loadable>
    </Screen>
  );
}

/**
 * One booking: what was booked with the agreed total on the right, when, who and where, the answer-by time when the customer is waiting
 * on you, and the status beneath.
 */
function BookingRow({ booking }: { booking: Booking }) {
  const t = useTokens();
  const id = bookingId(booking)!;
  const [label, tone] = bookingStatus(booking);
  const title = bookingTitle(booking);
  const total = bookingTotal(booking);
  const waiting = needsAnswer(booking);
  const by = waiting ? respondByText(booking) : null;
  const who = bookingWho(booking);
  const [bg, fg] = waiting ? [t.warningBg, t.warning] : tone === 'ok' ? [t.successBg, t.success] : tone === 'bad' ? [t.dangerBg, t.danger] : [t.tint, t.link];
  return (
    <Pressable onPress={() => router.push(`/bookings/${id}`)} accessibilityRole="button" accessibilityLabel={[title, label, bookingWhen(booking), by ? `Answer by ${by}` : null].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name="calendar" size={20} color={fg} /></View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{title}</Text>
              {total != null ? <Text style={[type.bodyStrong, { color: t.ink }]}>{inr(total)}</Text> : null}
            </View>
            <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{bookingWhen(booking) ?? 'Date to be confirmed'}</Text>
            {who ? <Text numberOfLines={1} style={[type.sub, { color: t.tertiary, marginTop: 1 }]}>{who}</Text> : null}
            {by ? <Text numberOfLines={1} style={[type.sub, { color: t.warning, marginTop: 1, fontWeight: '600' }]}>Answer by {by}</Text> : null}
            <View style={styles.tag}><Tag label={label} tone={tone} /></View>
          </View>
          <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginTop: 2 },
  body: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', marginTop: 8 },
});
