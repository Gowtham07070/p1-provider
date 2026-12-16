import { router as expoRouter, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { bookings as bookingApi } from '@/services/client';
import { bookingId, bookingStatus, bookingTotal, bookingWhen, groupBookings, needsAnswer, respondByText } from '@/services/booking-view.mjs';
import type { Booking } from '@/services/types';
import { Banner, Button, Cell, Group, Loadable, Screen, SectionHeading, Skeleton, StateView, StatPill, StatRow, Tag, inr, useTokens } from '@/ui';

const router = expoRouter as unknown as { push: (href: string) => void };

/** Bookings customers sent this partner, from GET /bookings. The server returns only this partner's bookings. */
export default function Bookings() {
  const t = useTokens();
  const { user } = useAuth();
  const [rows, setRows] = useState<Booking[]>();
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);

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
  const groups = groupBookings(rows ?? []);
  const row = (booking: Booking) => {
    const id = bookingId(booking)!;
    const [label, tone] = bookingStatus(booking);
    const total = bookingTotal(booking);
    const by = needsAnswer(booking) ? respondByText(booking) : null;
    const title = booking.agreementSnapshot?.items?.[0]?.title || 'Booking request';
    const sub = [bookingWhen(booking) ?? 'Date to be confirmed', total != null ? inr(total) : null, by ? `Answer by ${by}` : null].filter(Boolean).join(' · ');
    return <Cell key={id} icon="calendar" tone={tone === 'warn' ? 'warn' : 'brand'} title={title} sub={sub}
      trailing={<Tag label={label} tone={tone} />} accessibilityLabel={`${title}, ${label}`}
      onPress={() => router.push(`/bookings/${id}`)} />;
  };

  return (
    <Screen tabs header={{ kind: 'root', title: 'Bookings', sub: 'Booking requests customers sent you', right: <NotificationBell filled />, icon: 'calendar',
      summary: rows ? (
        <StatRow>
          <StatPill value={groups.answer.length} label="Need your answer" tone={groups.answer.length ? 'warn' : 'neutral'} icon="clock" />
          <StatPill value={groups.upcoming.length} label="Upcoming" icon="calendar" />
          <StatPill value={groups.past.length} label="Past" tone="neutral" />
        </StatRow>
      ) : undefined }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Loadable loading={!rows && !error} skeleton={<View style={{ gap: 12, marginTop: 16 }}><Skeleton height={64} /><Skeleton height={64} /><Skeleton height={64} /></View>}>{() => (
        !rows ? <StateView icon="alert" tone="bad" title="Bookings didn’t load" body={error} actionLabel="Try again" onAction={retry} />
        : !rows.length ? <StateView icon="calendar" title="No bookings yet"
            body="When a customer picks your quote and asks to book you, the request shows here for you to accept or decline."
            actionLabel="Open leads" onAction={() => router.push('/(tabs)/enquiries')} />
        : <>
          {error ? <Banner tone="warn" icon="alert">{error}</Banner> : null}
          {groups.answer.length ? <><SectionHeading first title="Needs your answer" trailing={String(groups.answer.length)} /><Group>{groups.answer.map(row)}</Group></> : null}
          {groups.upcoming.length ? <><SectionHeading first={!groups.answer.length} title="Upcoming" /><Group>{groups.upcoming.map(row)}</Group></> : null}
          {groups.past.length ? <><SectionHeading first={!groups.answer.length && !groups.upcoming.length} title="Past and closed" /><Group>{groups.past.map(row)}</Group></> : null}
          <View style={{ marginTop: 20 }}><Button label="Your quotes" variant="secondary" icon="receipt" onPress={() => router.push('/quotations')} /></View>
        </>)}</Loadable>
    </Screen>
  );
}
