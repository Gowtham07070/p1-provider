import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries, quotations } from '@/services/client';
import { QUOTE_FILTERS, quoteCounts, quoteMatches, quoteSections, quoteStage, quoteStatus, quoteValidity } from '@/services/quote-view.mjs';
import { leadTitle } from '@/services/tab-view.mjs';
import type { Quotation } from '@/services/types';
import { Banner, Button, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, StateView, Tag, categoryIcon, inr, shortDate, type, useTokens, LoadError } from '@/ui';

/** A quote with what it is for: the event, the customer and the place, taken from its enquiry. */
type Row = Quotation & { label: string; customer?: string; place?: string; eventDate?: string | null };
const PAGE = 30;

/**
 * Your quotes (v2), laid out like Leads: a search, one filter per stage with its count, then the quotes grouped by stage (drafts to
 * finish, quotes with the customer, accepted, closed). First load shows placeholder rows; a refresh keeps the list in place.
 */
export default function Quotations() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Row[]>();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Long lists render in steps so the screen stays quick however many quotes build up.
  const [shown, setShown] = useState(PAGE);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) return () => controller.abort();
    setError('');
    (async () => {
      try {
        const enquiries = await inquiries.list({ signal: controller.signal });
        const result: Row[] = [];
        // Five enquiries at a time, so a long history does not open dozens of requests at once.
        for (let i = 0; i < enquiries.length; i += 5) {
          const batch = enquiries.slice(i, i + 5);
          const pages = await Promise.all(batch.map(item => quotations.list(item.id, { signal: controller.signal })));
          pages.forEach((quotes, index) => {
            const enquiry = batch[index];
            for (const quote of quotes) result.push({
              ...quote, label: leadTitle(enquiry), customer: enquiry.customer?.name,
              place: [enquiry.locality, enquiry.city].filter(Boolean).join(', ') || undefined, eventDate: enquiry.eventDate,
            });
          });
        }
        if (!controller.signal.aborted && owner === user?.id) setData(result);
      } catch (cause) {
        if (!controller.signal.aborted) setError(friendlyError(cause));
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    })();
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const searched = useMemo(() => (data ?? []).filter(row => quoteMatches(row, search)), [data, search]);
  const counts = useMemo(() => quoteCounts(searched), [searched]);
  // In stage order, so the step-by-step cap cuts from the end of the list.
  const rows = useMemo(() => quoteSections(searched.filter(row => filter === 'ALL' || quoteStage(row.status) === filter)).flatMap(section => section.rows), [searched, filter]);
  const sections = useMemo(() => quoteSections(rows.slice(0, shown)), [rows, shown]);
  useEffect(() => setShown(PAGE), [filter, search]);
  const filtered = filter !== 'ALL' || !!search.trim();
  const all = useMemo(() => quoteCounts(data ?? []), [data]);
  const sub = !data ? 'Quotes you sent customers'
    : all.DRAFT ? `${all.DRAFT} ${all.DRAFT === 1 ? 'draft' : 'drafts'} to finish${all.SENT ? ` · ${all.SENT} with customers` : ''}`
    : all.SENT ? `${all.SENT} with customers` : 'Quotes you sent customers';

  return (
    <Screen header={{ kind: 'back', backLabel: 'Back', title: 'Your quotes', sub }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Field label="Search quotes" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search event, customer or status"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <View style={{ marginTop: 10 }}>
        <ChipRow>
          {QUOTE_FILTERS.map(([value, label]) => <Chip key={value} label={label} count={data ? counts[value] : undefined} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!data && !error} skeleton={
        <View accessibilityLabel="Loading your quotes" style={{ gap: 12, marginTop: 20 }}><Skeleton height={20} width="30%" /><Skeleton height={96} radius={18} /><Skeleton height={96} radius={18} /></View>
      }>{() => !data ? (
        <LoadError title="Your quotes didn’t load" error={error} onRetry={retry} />
      ) : (
        <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {rows.length ? (
            <>
              {sections.map(section => (
                <View key={section.key}>
                  <SectionHeading title={section.label} trailing={String(counts[section.key])} />
                  <Group>{section.rows.map(row => <QuoteRow key={row.id} row={row} />)}</Group>
                </View>
              ))}
              {rows.length > shown ? <View style={{ marginTop: 14 }}>
                <Button label={`Show more quotes (${rows.length - shown} left)`} variant="secondary" onPress={() => setShown(n => n + PAGE)} />
              </View> : null}
            </>
          ) : filtered ? (
            <StateView icon="search" title="No matching quotes" body="Try another search, or pick a different stage." actionLabel="Clear search and filters" onAction={() => { setFilter('ALL'); setSearch(''); }} />
          ) : (
            <StateView icon="receipt" title="No quotes yet" body="When you’re interested in a lead, you send the customer a quote. Your drafts and sent quotes show up here."
              actionLabel="Open lead invitations" onAction={() => router.push('/leads' as never)} />
          )}
        </>
      )}</Loadable>
    </Screen>
  );
}

/** One quote: the event with the total on the right, who and where, the version and how long it is valid, and its status beneath. */
function QuoteRow({ row }: { row: Row }) {
  const t = useTokens();
  const [label, tone] = quoteStatus(row.status);
  const total = inr(row.totalAmount);
  const who = [row.customer, row.place, row.eventDate ? shortDate(row.eventDate) : null].filter(Boolean).join(' · ');
  const stage = quoteStage(row.status);
  const details = [row.version > 1 ? `Version ${row.version}` : null, stage === 'DRAFT' || stage === 'SENT' ? quoteValidity(row) : null].filter(Boolean).join(' · ');
  const [bg, fg] = stage === 'DRAFT' ? [t.warningBg, t.warning] : stage === 'ACCEPTED' ? [t.successBg, t.success] : stage === 'CLOSED' ? [t.subtle, t.tertiary] : [t.tint, t.link];
  return (
    <Pressable onPress={() => router.push(`/quotations/${row.id}` as never)} accessibilityRole="button" accessibilityLabel={[row.label, total, label, who].filter(Boolean).join(', ')}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name={categoryIcon(row.label)} size={20} color={fg} /></View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{row.label}</Text>
              {total ? <Text style={[type.bodyStrong, { color: t.ink }]}>{total}</Text> : null}
            </View>
            {who ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{who}</Text> : null}
            {details ? <Text numberOfLines={1} style={[type.sub, { color: t.tertiary, marginTop: 1 }]}>{details}</Text> : null}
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
