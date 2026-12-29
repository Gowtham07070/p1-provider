import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { inquiries, leads } from '@/services/client';
import { inviteCache } from '@/services/invite-cache';
import { LEAD_FILTERS, invitationSummary, leadCounts, leadMatches, leadSections, leadStage, leadStatus, leadSummary, leadTitle, leadWhen, leadWho, replyDue } from '@/services/tab-view.mjs';
import { inviteStatus } from '@/services/lead-invitation-view.mjs';
import type { Inquiry, LeadInvitation } from '@/services/types';
import { Banner, Button, Cell, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, SectionHeading, Skeleton, StateView, Tag, categoryIcon, type, useTokens, LoadError } from '@/ui';

const PAGE = 30;

/**
 * Leads (v2), top to bottom: lead invitations (new requests from Keystone, which expire, so they come first with a count), a search,
 * one filter per stage with its count, then the leads grouped by stage: what needs the partner now, what is moving along, booked work
 * and closed leads. The server returns only this partner's enquiries and invitations.
 */
export default function Leads() {
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Inquiry[]>();
  // Invitations load alongside (undefined while checking, null if the check failed: the card still opens the full list).
  const [invites, setInvites] = useState<LeadInvitation[] | null | undefined>(() => inviteCache.list(user?.id));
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
    const cachedInvites = inviteCache.list(owner);
    if (cachedInvites) setInvites(cachedInvites);
    leads.list({ signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted && owner === user?.id) { inviteCache.setList(owner, rows); setInvites(rows); } })
      .catch(() => { if (!controller.signal.aborted) setInvites(null); });
    inquiries.list({ signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted && owner === user?.id) setData(rows); })
      .catch(cause => { if (!controller.signal.aborted) setError(friendlyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [user?.id, reload]));

  const retry = () => { setRefreshing(true); setReload(n => n + 1); };
  const searched = useMemo(() => (data ?? []).filter(item => leadMatches(item, search)), [data, search]);
  // This partner's invitation to each lead: one still waiting on their reply puts the lead under "Needs action", at the top.
  const inviteOf = useMemo(() => {
    const byRequest = new Map((invites ?? []).map(invite => [invite.requestId, invite]));
    return (item: Inquiry) => byRequest.get(item.id);
  }, [invites]);
  const counts = useMemo(() => leadCounts(searched, inviteOf), [searched, inviteOf]);
  // In stage order (needs action, in progress, booked, closed), so the step-by-step cap below cuts from the end of the list.
  const rows = useMemo(() => leadSections(searched.filter(item => filter === 'ALL' || leadStage(item.status, inviteOf(item)) === filter), inviteOf).flatMap(section => section.rows), [searched, filter, inviteOf]);
  const sections = useMemo(() => leadSections(rows.slice(0, shown), inviteOf), [rows, shown, inviteOf]);
  useEffect(() => setShown(PAGE), [filter, search]);
  const filtered = filter !== 'ALL' || !!search.trim();
  const toDo = useMemo(() => leadCounts(data ?? [], inviteOf).ACTION, [data, inviteOf]);
  const invitation = invites ? invitationSummary(invites) : null;
  const invitationSub = invites === undefined ? 'Checking for new requests…' : invitation ? invitation.text : 'Couldn’t check just now. Open to try again.';

  return (
    <Screen tabs header={{ kind: 'root', title: 'Leads', sub: toDo ? `${toDo} ${toDo === 1 ? 'lead needs' : 'leads need'} your action` : 'Requests for your business', right: <NotificationBell filled />, icon: 'sparkle' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={t.link} colors={[t.link]} />}>
      <Group>
        <Cell icon="sparkle" tone={invitation?.urgent ? 'warn' : 'brand'} title="Lead invitations" sub={invitationSub} chevron onPress={() => router.push('/leads' as never)}
          trailing={invitation?.open ? <Tag label={`${invitation.open} new`} tone={invitation.urgent ? 'warn' : 'brand'} /> : undefined} />
      </Group>

      <View style={{ marginTop: 20 }}>
        <Field label="Search leads" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search name, place or need"
          returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      {/* The stage filters sit on one line that scrolls sideways (running to the screen edges), each with how many leads it holds. */}
      <View style={{ marginTop: 10 }}>
        <ChipRow>
          {LEAD_FILTERS.map(([value, label]) => <Chip key={value} label={label} count={data ? counts[value] : undefined} selected={filter === value} onPress={() => setFilter(value)} />)}
        </ChipRow>
      </View>

      <Loadable loading={!data && !error} skeleton={
        <View style={{ gap: 12, marginTop: 20 }}><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /><Skeleton height={68} radius={14} /></View>
      }>{() => !data ? (
        <LoadError title="Leads didn’t load" error={error} onRetry={retry} />
      ) : (
        <>
          {error ? <View style={{ marginTop: 16 }}><Banner tone="warn" icon="alert">{error}</Banner></View> : null}
          {rows.length ? (
            <>
              {sections.map(section => (
                <View key={section.key}>
                  <SectionHeading title={section.label} trailing={String(counts[section.key])} />
                  <Group>
                    {section.rows.map(item => <LeadRow key={item.id} item={item} stage={section.key} invite={inviteOf(item)} />)}
                  </Group>
                </View>
              ))}
              {rows.length > shown ? <View style={{ marginTop: 14 }}>
                <Button label={`Show more leads (${rows.length - shown} left)`} variant="secondary" onPress={() => setShown(n => n + PAGE)} />
              </View> : null}
            </>
          ) : filtered ? (
            <StateView icon="search" title="No matching leads" body="Try another search, or pick a different stage." actionLabel="Clear search and filters" onAction={() => { setFilter('ALL'); setSearch(''); }} />
          ) : (
            <StateView icon="doc" title="No leads yet" body="When a customer enquiry is linked to your business it shows up here. New requests from Keystone arrive first as lead invitations, above." />
          )}
        </>
      )}</Loadable>
    </Screen>
  );
}

/**
 * One lead: what it is with the event date on the right, who and where, the customer's need on one line, and the exact status as a
 * tag underneath, so long statuses never squeeze the text.
 */
function LeadRow({ item, stage, invite }: { item: Inquiry; stage: string; invite?: LeadInvitation }) {
  const t = useTokens();
  // Waiting on this partner's reply: say where their invitation stands ("New", "Question sent"…) rather than the request's "Matching".
  const [label, tone] = replyDue(invite) && leadStage(item.status) !== 'ACTION' ? inviteStatus(invite) : leadStatus(item.status);
  const title = leadTitle(item);
  const who = leadWho(item);
  const when = leadWhen(item);
  const need = item.requirements?.trim().replace(/\s+/g, ' ') ?? '';
  const [bg, fg] = stage === 'ACTION' ? [t.warningBg, t.warning] : stage === 'BOOKED' ? [t.successBg, t.success] : [t.tint, t.link];
  return (
    <Pressable onPress={() => router.push(`/enquiries/${encodeURIComponent(item.id)}` as never)} accessibilityRole="button"
      accessibilityLabel={`${title}, ${label}. ${leadSummary(item)}`}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: t.press }]}>
          <View style={[styles.icon, { backgroundColor: bg }]}><Icon name={categoryIcon(title)} size={20} color={fg} /></View>
          <View style={styles.body}>
            <View style={styles.top}>
              <Text numberOfLines={1} style={[type.bodyStrong, styles.title, { color: t.ink }]}>{title}</Text>
              {when ? <Text style={[type.sub, { color: t.secondary, fontWeight: '600' }]}>{when}</Text> : null}
            </View>
            {who ? <Text numberOfLines={1} style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{who}</Text> : null}
            {need ? <Text numberOfLines={1} style={[type.sub, { color: t.tertiary, marginTop: 1 }]}>{need}</Text> : null}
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
