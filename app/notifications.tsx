import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { iconFor, routeForTarget, timeAgo, toneFor } from '@/services/notification-view.mjs';
import { notifications, type PartnerNotification } from '@/services/notifications';
import { Banner, Button, Cell, Group, Loadable, Screen, Skeleton, StateView, useTokens, LoadError } from '@/ui';

import { isOfflineError } from '@/services/network';
/**
 * The partner's notifications, newest first. Unread ones are marked with a dot. Tapping one marks it read and opens the screen it is
 * about, when the partner app has one. Pull to refresh; "Mark all read" in the header; more load at the end of the list.
 */
export default function Notifications() {
  const t = useTokens();
  const { user } = useAuth();
  const [items, setItems] = useState<PartnerNotification[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const ownerRef = useRef(user?.id);
  ownerRef.current = user?.id;

  const load = useCallback(async (signal?: AbortSignal) => {
    const owner = user?.id;
    try {
      const page = await notifications.list(null, signal);
      if (signal?.aborted || ownerRef.current !== owner) return;
      setItems(page.items); setCursor(page.nextCursor); setError('');
    } catch (cause) {
      if (!signal?.aborted && ownerRef.current === owner) setError(friendlyError(cause));
    } finally { if (!signal?.aborted) setRefreshing(false); }
  }, [user?.id]);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]));

  const refresh = () => { setRefreshing(true); void load(); };

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await notifications.list(cursor);
      setItems(current => {
        const seen = new Set((current ?? []).map(n => n.id));
        return [...(current ?? []), ...page.items.filter(n => !seen.has(n.id))];
      });
      setCursor(page.nextCursor);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setLoadingMore(false); }
  };

  const open = (item: PartnerNotification) => {
    if (!item.read) {
      // Shown as read straight away; Keystone is told in the background.
      setItems(current => current?.map(n => (n.id === item.id ? { ...n, read: true } : n)) ?? current);
      notifications.markRead(item.id).catch(() => undefined);
    }
    const href = routeForTarget(item.target);
    if (href) router.push(href as never);
  };

  const unread = items?.filter(n => !n.read).length ?? 0;
  const markAll = async () => {
    if (!unread || markingAll) return;
    setMarkingAll(true);
    try {
      await notifications.markAllRead();
      setItems(current => current?.map(n => ({ ...n, read: true })) ?? current);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { setMarkingAll(false); }
  };

  return (
    <Screen
      header={{
        kind: 'back', backLabel: 'Today', title: 'Notifications',
        sub: items ? (unread ? `${unread} unread` : 'You’re all caught up') : undefined,
        right: unread ? <Button label={markingAll ? 'Marking…' : 'Mark all read'} size="sm" variant="ghost" busy={markingAll} onPress={() => void markAll()} /> : undefined,
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}
    >
      {error && !items ? <LoadError title="Notifications didn’t load" error={error} onRetry={refresh} />
        : error && !isOfflineError(error) ? <Banner tone="bad" icon="alert" title="Notifications didn’t load" action={<Button label="Try again" size="sm" variant="secondary" onPress={refresh} />}>{error}</Banner> : null}
      <Loadable loading={!items && !error} skeleton={
        <View style={{ gap: 12 }} accessibilityLabel="Loading notifications"><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /></View>
      }>{() => items && !items.length ? (
        <StateView icon="bell" title="No notifications yet" body="New enquiries, quote replies, bookings and updates from Keystone will show up here." />
      ) : items ? (
        <>
          <Group>
            {items.map(item => {
              const opens = routeForTarget(item.target) !== null;
              return <Cell key={item.id} icon={iconFor(item.category)} tone={item.read ? 'brand' : toneFor(item.priority)}
                title={item.title} sub={`${item.message}\n${timeAgo(item.createdAt)}`} chevron={opens}
                accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}. ${item.message}. ${timeAgo(item.createdAt)}`}
                trailing={item.read ? undefined : <View style={[styles.dot, { backgroundColor: t.link }]} />}
                onPress={() => open(item)} />;
            })}
          </Group>
          {cursor ? <View style={{ marginTop: 14 }}><Button label={loadingMore ? 'Loading…' : 'Show older notifications'} variant="secondary" busy={loadingMore} onPress={() => void loadMore()} /></View> : null}
          {!cursor && items.length > 5 ? <Text style={[styles.end, { color: t.secondary }]}>That’s everything.</Text> : null}
        </>
      ) : null}</Loadable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5 },
  end: { textAlign: 'center', marginTop: 16, fontSize: 13 },
});
