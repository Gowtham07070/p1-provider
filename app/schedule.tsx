import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorState, Loading, ScreenHeader } from '@/components/common/UI';
import { EventCard } from '@/components/events/EventsUI';
import { radius, spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { eventCache } from '@/services/event-cache';
import type { ProviderEvent } from '@/services/events';

const PAGE_SIZE = 100;

export default function ScheduleScreen() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [events, setEvents] = useState<ProviderEvent[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) { setLoading(false); return () => controller.abort(); }
    const load = async () => {
      setError('');
      const first = await eventCache.events(owner, 1, PAGE_SIZE, controller.signal, refreshing);
      const pages = [first];
      for (let page = 2; page <= first.meta.totalPages; page += 1) {
        pages.push(await eventCache.events(owner, page, PAGE_SIZE, controller.signal, refreshing));
      }
      if (!controller.signal.aborted && owner === user?.id) setEvents(pages.flatMap((page) => page.data));
    };
    void load().catch((cause) => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) { setLoading(false); setRefreshing(false); } });
    return () => controller.abort();
  }, [user?.id, reload]));

  const upcoming = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const query = search.trim().toLowerCase();
    return events.filter((event) => event.eventDate && new Date(event.eventDate) >= start && !['COMPLETED', 'CANCELLED'].includes(event.status))
      .filter((event) => !query || [event.name, event.city, event.venue, ...(event.services?.map((service) => service.title) || [])].some((value) => value?.toLowerCase().includes(query)))
      .sort((a, b) => new Date(a.eventDate!).getTime() - new Date(b.eventDate!).getTime());
  }, [events, search]);
  const retry = () => { setRefreshing(true); setReload((value) => value + 1); };
  if (loading && !events.length && !error) return <Loading label="Loading upcoming events…" />;
  if (error && !events.length) return <ErrorState message={error} onRetry={retry} />;
  return <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
    <FlatList data={upcoming} keyExtractor={(item) => item.id} contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={colors.primary} />}
      ListHeaderComponent={<View><ScreenHeader title="Upcoming events" detail="A read-only schedule built from accepted event access and backend event dates." /><TextInput accessibilityLabel="Search upcoming events" value={search} onChangeText={setSearch} placeholder="Search event, city or service" placeholderTextColor={colors.secondary} style={[styles.search, { color: colors.text, backgroundColor: colors.input, borderColor: colors.border }]} /></View>}
      ListEmptyComponent={<Empty title="No upcoming events" detail={events.length ? 'No accessible events match this search and date range.' : 'Accepted events with a future date will appear here.'} />}
      renderItem={({ item }) => <EventCard title={item.name} detail={[new Date(item.eventDate!).toLocaleString(), item.city, item.venue, item.services?.map((service) => service.title).join(', ')].filter(Boolean).join(' · ')} status={item.status} onPress={() => router.push(`/events/${item.id}` as never)} />}
    />
  </SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1 }, list: { padding: spacing.lg, gap: spacing.md, flexGrow: 1 }, search: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16, marginBottom: spacing.lg } });
