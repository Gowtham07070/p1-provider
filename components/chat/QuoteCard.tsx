import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEDIA_WIDTH } from '@/components/chat/MessageMedia';
import type { MessageReference, QuoteSummary } from '@/services/partner-messaging';
import { cardFigures, cardStatus } from '@/services/quote-chat.mjs';
import { Button, Icon, inr, type, useTokens } from '@/ui';

/** As wide as a bubble's photos, so cards and media line up down the chat. */
export const QUOTE_CARD_WIDTH = MEDIA_WIDTH;

type Props = {
  /** The card's QUOTATION reference: the version it shows. */
  reference: MessageReference;
  /** The current summary of that quotation (the one Keystone read last, see currentQuotes), or null when it can't be shown. */
  quote: QuoteSummary | null;
  /** The versions this quotation has cards for in the chat (see cardVersions): the newest is the one last sent. */
  versions?: readonly number[];
  /** Read out after the card: its time, and whether the customer has read it. */
  when: string;
  /** Opens the quote's own screen. */
  onOpen: () => void;
  /**
   * Sends a new quote (a new version of it): offered as Revise once the customer asks for changes on this version, and as "Send a new
   * quote" once it was declined, withdrawn or expired, on the newest card, when its summary says one can be sent now (`revisable`).
   */
  onRevise: () => void;
};

/**
 * The partner's quote in the chat, inside their bubble: the total, the advance and balance, the first items and how long it stays valid,
 * then the customer's answer (Sent, Viewed, Approved, Declined with their reason, Changes asked with Revise, Expired, Withdrawn, Another
 * quote chosen, or Replaced once a newer version is sent), or Request closed once the customer closed or cancelled the request (no button).
 * Declined, withdrawn or expired need not be the end: while Keystone takes a new quote (`revisable`), the card's button reads "Send a new
 * quote". A card for an older version shows only
 * that it was replaced. Tapping it opens the quote.
 */
export function QuoteCard({ reference, quote, versions, when, onOpen, onRevise }: Props) {
  const t = useTokens();
  const status = cardStatus(reference, quote, versions);
  const figures = cardFigures(reference, quote);
  const version = Number(reference.version) || 0;
  const tone = { brand: t.link, ok: t.success, warn: t.warning, bad: t.danger, neutral: t.secondary }[status.tone];
  const plan = figures ? (figures.balance > 0 ? `Advance ${inr(figures.advance)} · Balance ${inr(figures.balance)}` : 'Full payment when booking') : '';
  const said = [
    `Your quote${version ? `, version ${version}` : ''}`, figures ? inr(figures.total) : '', plan, figures?.validity ?? '',
    status.label, status.note ? `They wrote: ${status.note}` : '', status.detail, when,
  ].filter(Boolean).join('. ');

  return (
    <View style={[styles.card, { backgroundColor: t.surface }]}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={said} accessibilityHint="Opens the quote"
        style={({ pressed }) => [styles.body, pressed && { backgroundColor: t.press }]}>
        <View style={styles.head}>
          <Icon name="receipt" size={16} color={t.link} strokeWidth={2.2} />
          <Text style={[type.caption, { color: t.secondary, flex: 1 }]}>{version ? `Your quote · v${version}` : 'Your quote'}</Text>
          <Icon name="chev" size={16} color={t.tertiary} strokeWidth={2.2} />
        </View>
        {figures ? (
          <>
            <Text style={[type.money, styles.total, { color: t.ink }]}>{inr(figures.total)}</Text>
            <Text style={[type.foot, { color: t.secondary }]}>{plan}</Text>
            <View style={styles.items}>
              {figures.pdf ? <Text style={[type.foot, { color: t.ink }]}>Quotation PDF</Text>
                : figures.items.map((item, index) => <Text key={`${index}-${item}`} numberOfLines={1} style={[type.foot, { color: t.ink }]}>{item}</Text>)}
              {figures.more ? <Text style={[type.foot, { color: t.secondary }]}>+{figures.more} more</Text> : null}
            </View>
            {figures.validity ? (
              <View style={styles.valid}>
                <Icon name="clock" size={13} color={t.secondary} strokeWidth={2} />
                <Text style={[type.foot, { color: t.secondary }]}>{figures.validity}</Text>
              </View>
            ) : null}
          </>
        ) : null}
        <View style={[styles.rule, { backgroundColor: t.separator }]} />
        <View style={styles.status}>
          <Icon name={status.icon} size={16} color={tone} strokeWidth={2.4} />
          <Text style={[type.sub, { color: tone, fontWeight: '600', flex: 1 }]}>{status.label}</Text>
        </View>
        {status.note ? <Text style={[type.foot, styles.note, { color: t.ink }]}>“{status.note}”</Text> : null}
        {status.detail ? <Text style={[type.foot, { color: t.secondary }]}>{status.detail}</Text> : null}
      </Pressable>
      {status.revise ? (
        <View style={styles.action}>
          <Button label={status.reviseLabel} icon="edit" variant="secondary" size="sm" block onPress={onRevise} accessibilityHint="Choose how to write your new quote" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: QUOTE_CARD_WIDTH, borderRadius: 8, overflow: 'hidden' },
  body: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  total: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  items: { marginTop: 6, gap: 1 },
  valid: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  note: { fontStyle: 'italic', marginTop: 2 },
  action: { paddingHorizontal: 12, paddingBottom: 12 },
});
