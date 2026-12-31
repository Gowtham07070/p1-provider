import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { QuoteOption } from '@/services/partner-messaging';
import { QUOTE_WAYS, quoteOptionAction, quoteOptionTitle, sheetStart } from '@/services/quote-chat.mjs';
import type { QuoteMode } from '@/services/quote-form.mjs';
import { BottomSheet, Icon, type, useTokens, type IconName } from '@/ui';

type Props = {
  options: QuoteOption[];
  /** The partner picked a PDF in the chat to send as the quote: each request says what that PDF does with it, and there is no second step. */
  file?: boolean;
  onClosed: () => void;
  /** The request (and, for a new quote, how to write it), once the sheet has gone. */
  onPick: (option: QuoteOption, mode?: QuoteMode) => void;
};

/**
 * "Send quote": the customer's requests this partner can quote, each (event type · area · date) with what tapping it does (write a quote,
 * send the draft, revise, or share it again). A request with no quote yet then asks, in this same sheet, how to write it: upload the
 * partner's own quotation PDF, or enter the details. When it is the only request, the sheet opens at that choice.
 */
export function QuoteOptionsSheet({ options, file = false, onClosed, onPick }: Props) {
  const t = useTokens();
  const [picked, setPicked] = useState<QuoteOption | null>(() => sheetStart(options, file));
  return (
    <BottomSheet title="Send quote" closeLabel="Close Send quote" onClosed={onClosed}
      header={<View style={styles.heading}>
        <Text accessibilityRole="header" style={[type.section, { color: t.ink }]}>{picked ? 'How do you want to quote?' : 'Which request is it for?'}</Text>
        {picked ? <Text style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{quoteOptionTitle(picked)}</Text> : null}
      </View>}>
      {dismiss => (
        <View style={styles.list}>
          {picked ? QUOTE_WAYS.map(way => (
            <Row key={way.mode} icon={way.icon} title={way.label} sub={way.detail} onPress={() => { dismiss(() => onPick(picked, way.mode)); }} />
          )) : options.map(option => {
            const action = quoteOptionAction(option, file);
            if (!action) return null;
            // A new quote without a PDF picked: how to write it comes next, in this sheet.
            const ways = !file && option.action === 'CREATE';
            return (
              <Row key={option.requestId} icon={action.icon} title={quoteOptionTitle(option)} sub={[action.label, action.why].filter(Boolean).join(' · ')}
                onPress={() => { if (ways) setPicked(option); else dismiss(() => onPick(option)); }} />
            );
          })}
        </View>
      )}
    </BottomSheet>
  );
}

function Row({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.press : 'transparent' }]}>
      <View style={[styles.icon, { backgroundColor: t.tint }]}><Icon name={icon} size={19} color={t.link} strokeWidth={2.1} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.bodyStrong, { color: t.ink }]}>{title}</Text>
        <Text style={[type.sub, { color: t.link, marginTop: 1 }]}>{sub}</Text>
      </View>
      <Icon name="chev" size={18} color={t.tertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 20, paddingBottom: 8 },
  list: { paddingHorizontal: 12, paddingBottom: 12, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
