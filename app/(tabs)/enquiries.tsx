import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries } from '@/services/client';
import { LEAD_FILTERS, leadMatches, leadStatus, leadSummary } from '@/services/tab-view.mjs';
import type { Inquiry } from '@/services/types';
import { Banner, Button, Cell, Chip, ChipRow, Field, Group, Loadable, Screen, SectionHeading, Skeleton, StateView, StatPill, StatRow, Tag, categoryIcon, useTokens } from '@/ui';

const PAGE = 30;

/**
 * Leads (v2): customer enquiries linked to this partner, with a way into Keystone's lead invitations, a search and status filters.
 * The server returns only this partner's enquiries.
 */
export default function Leads() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Inquiry[]>();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  // Long lists render in steps so the tab stays quick however many leads build up.
  const [shown, setShown] = useState(PAGE);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) return () => controller.abort();
    setError('');
    inquiries.list({ signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted && owner === user?.id) setData(rows); })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const rows = useMemo(() => (data ?? []).filter(item => (filter === 'ALL' || item.status === filter) && leadMatches(item, search)), [data, filter, search]);
  useEffect(() => setShown(PAGE), [filter, search]);
  const filtered = filter !== 'ALL' || !!search.trim();
  const count = (status: string) => (data ?? []).filter(item => item.status === status).length;
  const toggle = (status: string) => () => setFilter(current => (current === status ? 'ALL' : status));

  return (
    <Screen tabs header={{ kind: 'root', title: 'Leads', sub: 'Requests for your business', right: <NotificationBell filled />, icon: 'sparkle',
      summary: data ? (
        <StatRow>
          <StatPill value={count('NEW')} label="New" icon="sparkle" selected={filter === 'NEW'} onPress={toggle('NEW')} />
          <StatPill value={count('QUOTATION_PENDING')} label="Quote pending" tone="warn" selected={filter === 'QUOTATION_PENDING'} onPress={toggle('QUOTATION_PENDING')} />
          <StatPill value={data.length} label="All" tone="neutral" selected={filter === 'ALL'} onPress={() => setFilter('ALL')} />
        </StatRow>
      ) : undefined }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Group>
        <Cell icon="sparkle" title="Lead invitations" sub="New requests Keystone matched to your business" chevron onPress={() => router.push('/leads' as never)} />
      </Group>

      <View style={{ marginTop: 16 }}>
        <Field label="Search leads" leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Customer, place or requirement"
          returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      <View style={{ marginTop: 4 }}>
        <ChipRow>
          {LEAD_FILTERS.map(([value, label]) => <Chip key={value} label={label} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!data && !error} skeleton={
        <View style={{ gap: 12, marginTop: 20 }}><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /></View>
      }>{() => !data ? (
        <StateView icon="alert" tone="bad" title="Leads didn’t load" body={error} actionLabel="Try again" onAction={retry} />
      ) : (
        <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {rows.length ? (
            <>
              <SectionHeading title={filtered ? 'Matching leads' : 'Your leads'} trailing={String(rows.length)} />
              <Group>
                {rows.slice(0, shown).map(item => {
                  const [label, tone] = leadStatus(item.status);
                  const title = item.category?.name || 'Event enquiry';
                  const summary = leadSummary(item);
                  const sub = [summary, item.requirements?.trim() ? item.requirements.trim().replace(/\s+/g, ' ').slice(0, 90) : null].filter(Boolean).join('\n');
                  return <Cell key={item.id} icon={categoryIcon(title)} title={title} sub={sub || undefined}
                    trailing={<Tag label={label} tone={tone} />} accessibilityLabel={`${title}, ${label}. ${summary}`}
                    onPress={() => router.push(`/enquiries/${encodeURIComponent(item.id)}` as never)} />;
                })}
              </Group>
              {rows.length > shown ? <View style={{ marginTop: 14 }}>
                <Button label={`Show more leads (${rows.length - shown} left)`} variant="secondary" onPress={() => setShown(n => n + PAGE)} />
              </View> : null}
            </>
          ) : (
            <StateView icon="doc" title={filtered ? 'No matching leads' : 'No leads yet'}
              body={filtered ? 'Change the search or pick another status.' : 'Customer enquiries linked to your business show up here. New ones Keystone matches to you arrive as lead invitations.'}
              actionLabel={filtered ? 'Clear filters' : 'Open lead invitations'}
              onAction={filtered ? () => { setFilter('ALL'); setSearch(''); } : () => router.push('/leads' as never)} />
          )}
        </>
      )}</Loadable>
    </Screen>
  );
}
