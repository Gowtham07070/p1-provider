import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { leads } from '@/services/client';
import { inviteCache } from '@/services/invite-cache';
import { inviteBudget, inviteGuests, invitePriority, inviteStatus, inviteTitle, inviteWhen, inviteWhere, isOpenInvite, sortInvites, timeLeft } from '@/services/lead-invitation-view.mjs';
import type { LeadInvitation } from '@/services/types';
import { Banner, Group, Icon, Loadable, Screen, Segmented, Skeleton, StateView, Tag, categoryIcon, type, useTokens, LoadError } from '@/ui';
import { selectionTick } from '@/ui/haptics';
import { reduceMotion } from '@/ui/motion';

type Tab = 'open' | 'past';
const TABS: readonly Tab[] = ['open', 'past'];

/**
 * Lead invitations (v2): customer requests Keystone offers this partner for a limited time. Open ones come first, soonest deadline
 * first, each with how long is left; past ones (answered, declined or run out) sit under "Past". The two lists are side-by-side
 * pages: swipe left or right to switch (the Open/Past switch follows), or tap the switch. The server returns only this partner's
 * invitations.
 */
export default function LeadInvitations() {
  const t = useTokens();
  const { user } = useAuth();
  // Starts from what the Leads tab already loaded, so the screen slides in drawn; it refreshes straight after.
  const [items, setItems] = useState<LeadInvitation[] | undefined>(() => inviteCache.list(user?.id));
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('open');
  const { width, height: screenHeight } = useWindowDimensions();
  // Pages reach down to the bottom of the screen, so a sideways swipe anywhere below the switch is a swipe, not a pull.
  const fill = Math.max(0, screenHeight - 300);
  // Pull-to-refresh pauses while the pages are being swiped, so a sideways swipe that drifts downwards never refreshes.
  const [swiping, setSwiping] = useState(false);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const shownTab = useRef<Tab>('open');
  // Each page's height: the pager takes the open page's, so a short page never leaves a gap under it.
  const [heights, setHeights] = useState<Record<Tab, number>>({ open: 0, past: 0 });

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) { setItems([]); return () => controller.abort(); }
    // Coming back from an invitation: show its new state at once (it updated the shared copy), then refresh.
    const cached = inviteCache.list(owner);
    if (cached) setItems(cached);
    setError('');
    leads.list({ signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && owner === user?.id) {
        if (!Array.isArray(result)) throw new Error('Invalid lead invitation list received.');
        inviteCache.setList(owner, result);
        setItems(result);
      }
    }).catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(v => v + 1); };
  const now = Date.now();
  const open = useMemo(() => sortInvites((items ?? []).filter(item => isOpenInvite(item, now)), true), [items, now]);
  const past = useMemo(() => sortInvites((items ?? []).filter(item => !isOpenInvite(item, now)), false), [items, now]);

  // Tapping the switch slides the pages; swiping the pages moves the switch (with a light tick as the page changes).
  // True only while a finger is swiping the pages (and their glide after it). A slide started by tapping the switch is not a swipe:
  // reading its in-between positions flipped the tab back and forth, so the switch animated twice.
  const dragging = useRef(false);
  const choose = (next: Tab) => {
    dragging.current = false;
    shownTab.current = next;
    setTab(next);
    pager.current?.scrollTo({ x: TABS.indexOf(next) * width, animated: !reduceMotion() });
  };
  const onSwipe = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!dragging.current) return;
    const next = TABS[Math.round(event.nativeEvent.contentOffset.x / width)];
    if (!next || next === shownTab.current) return;
    shownTab.current = next;
    selectionTick();
    setTab(next);
  };
  // After a rotation (a new width) keep the open page in view.
  useEffect(() => { pager.current?.scrollTo({ x: TABS.indexOf(shownTab.current) * width, animated: false }); }, [width]);

  const page = (kind: Tab) => {
    const rows = kind === 'open' ? open : past;
    return (
      <View key={kind} style={{ width, minHeight: fill, paddingHorizontal: 20 }} onLayout={event => {
        const height = Math.ceil(event.nativeEvent.layout.height);
        setHeights(current => (current[kind] === height ? current : { ...current, [kind]: height }));
      }}>
        {rows.length ? (
          <Group inset={64}>{rows.map(item => <InviteRow key={item.id} item={item} now={now} />)}</Group>
        ) : kind === 'open' ? (
          <StateView icon="sparkle" title="No invitations right now"
            body="When a customer’s request fits your services and areas, Keystone sends it here and notifies you. Reply before the time runs out." />
        ) : (
          <StateView icon="clock" title="No past invitations" body="Invitations you have answered, declined or let run out are kept here." />
        )}
        {kind === 'open' && rows.length ? (
          <Text style={[type.sub, { color: t.secondary, marginTop: 14, marginHorizontal: 2 }]}>
            Unanswered invitations expire, and Keystone then offers the request to other partners.
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Back', title: 'Lead invitations',
        sub: items ? (open.length ? `${open.length} waiting for your reply` : 'Nothing waiting for a reply') : 'Requests Keystone matched to your business' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} enabled={!swiping} tintColor={t.link} colors={[t.link]} />}
    >
      <Segmented options={[{ value: 'open', label: items ? `Open · ${open.length}` : 'Open' }, { value: 'past', label: items ? `Past · ${past.length}` : 'Past' }]}
        value={tab} onChange={choose} />

      <Loadable loading={!items && !error} skeleton={
        <View style={{ gap: 12, marginTop: 18 }}><Skeleton height={104} radius={18} /><Skeleton height={104} radius={18} /></View>
      }>{() => !items ? (
        <LoadError title="Invitations didn’t load" error={error} onRetry={retry} />
      ) : (
        <View style={{ marginTop: 18 }}>
          {error ? <View style={{ marginBottom: 14 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {/* Full-width pages (out to the screen edges), swiped sideways; the open page sets the height. */}
          <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onSwipe} scrollEventThrottle={16}
            onScrollBeginDrag={() => { dragging.current = true; setSwiping(true); }} onScrollEndDrag={() => setSwiping(false)}
            onMomentumScrollEnd={event => { onSwipe(event); dragging.current = false; setSwiping(false); }}
            style={{ marginHorizontal: -20, height: heights[tab] || undefined }} contentContainerStyle={{ alignItems: 'flex-start' }}
            accessibilityLabel={tab === 'open' ? 'Open invitations' : 'Past invitations'}>
            {TABS.map(page)}
          </ScrollView>
        </View>
      )}</Loadable>
    </Screen>
  );
}

/**
 * One invitation: what the event is with the time left on the right (open ones), when and where, guests and budget, and its status
 * underneath.
 */
function InviteRow({ item, now }: { item: LeadInvitation; now: number }) {
  const t = useTokens();
  const snapshot = item.requestSnapshot ?? {};
  const title = inviteTitle(snapshot);
  const open = isOpenInvite(item, now);
  const left = timeLeft(item.expiresAt, now);
  const [label, tone] = inviteStatus(item, now);
  const { date } = inviteWhen(snapshot);
  const where = inviteWhere(snapshot);
  const details = [inviteGuests(snapshot), inviteBudget(snapshot)].filter(Boolean).join(' · ');
  const urgent = open && left.tone === 'bad';
  // The customer marked it Priority (a boost): said beside its status, and first to screen readers.
  const priority = invitePriority(item);
  return (
    <Pressable onPress={() => router.push(`/leads/${item.id}` as never)} accessibilityRole="button"
      accessibilityLabel={[priority, title, label, open ? left.label : null, date, where].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: urgent ? t.dangerBg : open ? t.tint : t.subtle }]}>
            <Icon name={categoryIcon(title)} size={20} color={urgent ? t.danger : open ? t.link : t.tertiary} />
          </View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{title}</Text>
              {open ? <Tag icon="clock" label={left.label} tone={left.tone} /> : null}
            </View>
            {date || where ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 3 }]}>{[date, where].filter(Boolean).join(' · ')}</Text> : null}
            {details ? <Text numberOfLines={1} style={[type.sub, { color: t.tertiary, marginTop: 1 }]}>{details}</Text> : null}
            <View style={styles.tag}><Tag label={label} tone={tone} />{priority ? <Tag icon="star" label={priority} tone="warn" /> : null}</View>
          </View>
          <Icon name="chev" size={18} color={t.tertiary} strokeWidth={2.2} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  icon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginTop: 2 },
  body: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
});
