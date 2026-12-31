import { router, useFocusEffect } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { bookings as bookingApi, inquiries, leads } from '@/services/client';
import { inviteCache } from '@/services/invite-cache';
import { LEAD_SEGMENTS, leadCard, leadGroups, leadItemMatches, leadItems, leadSegment, type LeadItem, type LeadSegmentKey } from '@/services/tab-view.mjs';
import type { Booking, Inquiry, LeadInvitation } from '@/services/types';
import { Banner, Button, Chip, ChipRow, Field, Group, ListRow, Loadable, LoadError, Screen, Segmented, Skeleton, StateView, categoryIcon, useTokens } from '@/ui';

const PAGE = 30;
/** As in the customer app: a search only once the list is long. */
const LONG_LIST = 8;

type Lead = LeadItem<Inquiry, LeadInvitation, Booking>;

/**
 * Leads, laid out like the customer app's "Bookings and requests" (its layout and behaviour, in the partner app's own look):
 * - one two-way switch: Invites (requests not quoted yet) and Quoted (quoted, or booked). Each lead is in exactly one.
 * - in each, a search once the list is long, then the groups as filters (All, Needs you, Waiting, Booked, Past, each with its count,
 *   only those with leads) over ONE list with no headings: All keeps the groups' order, what needs the partner first.
 * - one compact card per lead: what and where with the date on the right, then "● status · fact" (the deadline and the budget, or the
 *   booking's status and agreed total), and a small button for what needs the partner now: Reply, Quote or Answer.
 * No bottom button: partners cannot post requests; their one create action (a quote) sits on its lead's card. Both segments stay
 * mounted, so each keeps its search and place while switching. The server returns only this partner's leads, invitations and bookings.
 */
export default function Leads() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Inquiry[]>();
  // Invitations load alongside (undefined while checking, null if the check failed with nothing remembered).
  const [invites, setInvites] = useState<LeadInvitation[] | null | undefined>(() => inviteCache.list(user?.id));
  // This partner's bookings (the Bookings tab's first page): a lead's agreed total, and whether it was won. Null if they failed to load.
  const [booked, setBooked] = useState<Booking[] | null>();
  const [segment, setSegment] = useState<LeadSegmentKey>('invites');
  const [error, setError] = useState('');
  // Why the invitations did not load (shown when a segment has nothing else to show).
  const [inviteError, setInviteError] = useState('');
  // The time groups and deadlines are worked out at: taken again on every visit and pull, so they move on even when every read fails.
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    setNow(Date.now());
    if (!owner) return () => controller.abort();
    setError('');
    const cachedInvites = inviteCache.list(owner);
    if (cachedInvites) setInvites(cachedInvites);
    // A failed read keeps what is shown (null only when nothing was shown yet), so leads never jump between segments on a bad connection.
    Promise.allSettled([
      leads.list({ signal: controller.signal })
        .then(rows => { if (!controller.signal.aborted && owner === user?.id) { inviteCache.setList(owner, rows); setInvites(rows); setInviteError(''); } })
        .catch(cause => { if (!controller.signal.aborted) { setInviteError(friendlyError(cause)); setInvites(current => current ?? null); } }),
      inquiries.list({ signal: controller.signal })
        .then(rows => { if (!controller.signal.aborted && owner === user?.id) setData(rows); })
        .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); }),
      bookingApi.list({ signal: controller.signal })
        .then(rows => { if (!controller.signal.aborted && owner === user?.id) setBooked(rows); })
        .catch(() => { if (!controller.signal.aborted) setBooked(current => current ?? null); }),
    ]).finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const items = useMemo(() => leadItems(data, invites, booked), [data, invites, booked]);
  const bySegment = useMemo(() => ({
    invites: items.filter(item => leadSegment(item, now) === 'invites'),
    quotes: items.filter(item => leadSegment(item, now) === 'quotes'),
  }), [items, now]);
  // On a cold load the placeholders wait for all three reads, so no lead jumps between segments when the bookings arrive.
  const settled = invites !== undefined && (data !== undefined || !!error) && booked !== undefined;
  // The invitations did not load: a segment with nothing in it says so in its place (a failed check is never shown as "none yet"),
  // and one with leads keeps them under a banner.
  const invitesFailed = invites === null;
  const notice = error || (invitesFailed && bySegment[segment].length ? 'Invites didn’t load. Pull to refresh.' : '');

  return (
    <Screen tabs header={{ kind: 'root', title: 'Leads', right: <NotificationBell filled />, icon: 'sparkle' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <View style={{ marginTop: 4 }}>
        <Segmented options={LEAD_SEGMENTS} value={segment} onChange={setSegment} />
      </View>

      <Loadable loading={!settled} skeleton={
        <View accessibilityLabel="Loading your leads" style={{ gap: 12, marginTop: 16 }}><Skeleton width="30%" height={14} radius={7} /><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /></View>
      }>{() => !data && !invites ? (
        <LoadError title="Leads didn’t load" error={error} onRetry={retry} />
      ) : (
        <>
          {/* One banner for both segments. */}
          {notice ? <View style={{ marginTop: 12 }}><Banner tone="warn" icon="alert">{notice}</Banner></View> : null}
          <View style={segment === 'invites' ? undefined : { display: 'none' }}>
            <LeadSegment kind="invites" all={bySegment.invites} other={bySegment.quotes.length} now={now} invitesFailed={invitesFailed} inviteError={inviteError} onRetry={retry} onSwitch={setSegment} />
          </View>
          <View style={segment === 'quotes' ? undefined : { display: 'none' }}>
            <LeadSegment kind="quotes" all={bySegment.quotes} other={bySegment.invites.length} now={now} invitesFailed={invitesFailed} inviteError={inviteError} onRetry={retry} onSwitch={setSegment} />
          </View>
        </>
      )}</Loadable>
    </Screen>
  );
}

/**
 * One segment: a search once it is long, the leads under small group labels, and "Show more" while there are more. `all` is the
 * segment's leads and `other` how many the other segment has (for the empty state).
 */
function LeadSegment({ kind, all, other, now, invitesFailed, inviteError, onRetry, onSwitch }: {
  kind: LeadSegmentKey; all: Lead[]; other: number; now: number; invitesFailed: boolean; inviteError: string; onRetry: () => void; onSwitch: (next: LeadSegmentKey) => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  // Long lists render in steps so the tab stays quick however many leads build up.
  const [shown, setShown] = useState(PAGE);
  const searchable = all.length > LONG_LIST;
  const query = searchable ? search : '';
  const sections = useMemo(() => leadGroups(all.filter(item => leadItemMatches(item, query, now)), kind, now), [all, query, kind, now]);
  // The groups as filters (All, Needs you, Waiting, Booked, Past), only those with leads; a chosen one that empties falls back to All.
  const groups = sections.filter(section => section.rows.length > 0);
  const chosen = filter !== 'ALL' && !groups.some(section => section.key === filter) ? 'ALL' : filter;
  // One list, no headings: All keeps the groups' order (what needs you first), a filter shows its group.
  const rows = useMemo(() => (chosen === 'ALL' ? groups : groups.filter(section => section.key === chosen)).flatMap(section => section.rows), [groups, chosen]);
  const total = rows.length;
  const allCount = groups.reduce((n, section) => n + section.rows.length, 0);
  useEffect(() => setShown(PAGE), [search, chosen]);

  return (
    <>
      {searchable ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Search leads" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search event, place or need"
            returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
        </View>
      ) : null}
      {/* Filters, not headings: the groups on one line that scrolls sideways, each with its count; none while there is only one. */}
      {groups.length > 1 ? (
        <View style={{ marginTop: 12 }}>
          <ChipRow>
            <Chip label="All" count={allCount} selected={chosen === 'ALL'} onPress={() => setFilter('ALL')} />
            {groups.map(section => <Chip key={section.key} label={section.label} count={section.rows.length} selected={chosen === section.key} onPress={() => setFilter(section.key)} />)}
          </ChipRow>
        </View>
      ) : null}
      {total ? <View style={{ marginTop: 12 }}><Group>{rows.slice(0, shown).map(item => <LeadCard key={item.id} item={item} now={now} />)}</Group></View> : null}
      {total > shown ? <View style={{ marginTop: 14 }}>
        <Button label={`Show more leads (${total - shown} left)`} variant="secondary" onPress={() => setShown(n => n + PAGE)} />
      </View> : null}
      {total > 0 ? null
        : query.trim() ? <StateView icon="search" title="No matching leads" body="Check the spelling" actionLabel="Clear search" onAction={() => setSearch('')} />
        // Without the invitations this segment cannot tell whether it is empty: as the customer app, a failed load is never shown as none.
        : invitesFailed ? <LoadError title={kind === 'invites' ? 'Invites didn’t load' : 'Quotes didn’t load'} error={inviteError} onRetry={onRetry} />
        : kind === 'invites' ? (other > 0
          ? <StateView icon="sparkle" title="No new invites" body="New requests show here" actionLabel="See quoted" onAction={() => onSwitch('quotes')} />
          : <StateView icon="sparkle" title="No invites yet" body="New requests show here" />)
        : other > 0 ? <StateView icon="receipt" title="Nothing quoted yet" body="Leads you quote show here" actionLabel="See invites" onAction={() => onSwitch('invites')} />
        : <StateView icon="receipt" title="Nothing quoted yet" body="Leads you quote show here" />}
    </>
  );
}

/**
 * One lead as a compact two-line card: what and where with the date on the right, then "● status · fact", and a small button when it
 * needs the partner. A tap opens the invitation (Invites), the booking, or else the enquiry; the priority boost is read out first.
 */
const LeadCard = memo(function LeadCard({ item, now }: { item: Lead; now: number }) {
  const card = leadCard(item, now);
  const openRow = () => {
    if (card.open.kind === 'invite') router.push(`/leads/${encodeURIComponent(card.open.id)}` as never);
    else if (card.open.kind === 'booking') router.push(`/bookings/${encodeURIComponent(card.open.id)}` as never);
    else router.push(`/enquiries/${encodeURIComponent(item.id)}` as never);
  };
  // Reply opens the invitation (interested, a question or decline); Quote goes straight to the quote form; Answer opens the booking.
  const act = () => {
    if (card.action?.kind === 'quote' && item.invite) router.push({ pathname: '/quotations/create', params: { inquiryId: item.invite.requestId } } as never);
    else openRow();
  };
  return (
    <ListRow icon={categoryIcon(card.base)} tone={card.tone} title={card.title} right={card.date || undefined} status={card.status} fact={card.fact || undefined}
      action={card.action ? { label: card.action.label, onPress: act } : undefined}
      accessibilityLabel={[card.priority, card.title, card.date, card.status[0], card.fact].filter(Boolean).join(', ')} onPress={openRow} />
  );
});
