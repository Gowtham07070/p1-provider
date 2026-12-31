import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { QuoteAction, QuoteOption } from '@/services/partner-messaging';
import { QUOTE_WAYS, actionChoices, actionStep, chooseAction, quoteOptionLine, quoteOptionTitle, requestStep, sheetStart, type QuoteSheetStep } from '@/services/quote-chat.mjs';
import type { QuoteMode } from '@/services/quote-form.mjs';
import { BottomSheet, Icon, type, useTokens, type IconName, type SheetDismiss } from '@/ui';

type Props = {
  options: QuoteOption[];
  /** The partner picked a PDF in the chat to send as the quote: each request says what that PDF does with it, and there is no second step. */
  file?: boolean;
  onClosed: () => void;
  /** The request with the action chosen (its `action`) and, for a quote to write, how to write it, once the sheet has gone. */
  onPick: (option: QuoteOption, mode?: QuoteMode) => void;
};

/** The request picked, and what the sheet asks about it: what to do with it, or how to write its quote. */
type At = { option: QuoteOption; step: Exclude<QuoteSheetStep, 'pick'> };

const HEADING: Record<'requests' | At['step'], string> = {
  requests: 'Which request is it for?', actions: 'What do you want to do?', ways: 'How do you want to quote?',
};

/**
 * "Send quote": the customer's requests this partner can quote, each (event type · area · date) with what tapping it does (write a quote,
 * send the draft, send a new quote, or share it again). A request that allows several things (an open quote: share it again, or send a new
 * quote that replaces it) then asks which, in this same sheet; a quote to write (a new one, or a new quote on the request) asks how: upload
 * the partner's own quotation PDF, or enter the details. When it is the only request, the sheet opens at that question.
 */
export function QuoteOptionsSheet({ options, file = false, onClosed, onPick }: Props) {
  const t = useTokens();
  const [at, setAt] = useState<At | null>(() => {
    const start = sheetStart(options, file);
    const step = start ? requestStep(start) : 'pick';
    return start && step !== 'pick' ? { option: start, step } : null;
  });
  /** The next step for a request (with the action chosen): ask more here, or hand it over once the sheet has gone. */
  const next = (option: QuoteOption, step: QuoteSheetStep, dismiss: SheetDismiss) => {
    if (step === 'pick') dismiss(() => onPick(option));
    else setAt({ option, step });
  };
  const choose = (option: QuoteOption, action: QuoteAction, dismiss: SheetDismiss) => {
    const chosen = chooseAction(option, action);
    if (chosen) next(chosen, actionStep(action), dismiss);
  };
  return (
    <BottomSheet title="Send quote" closeLabel="Close Send quote" onClosed={onClosed}
      header={<View style={styles.heading}>
        <Text accessibilityRole="header" style={[type.section, { color: t.ink }]}>{HEADING[at?.step ?? 'requests']}</Text>
        {at ? <Text style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{quoteOptionTitle(at.option)}</Text> : null}
      </View>}>
      {dismiss => (
        <View style={styles.list}>
          {at?.step === 'ways' ? QUOTE_WAYS.map(way => (
            <Row key={way.mode} icon={way.icon} title={way.label} sub={way.detail} onPress={() => { dismiss(() => onPick(at.option, way.mode)); }} />
          )) : at?.step === 'actions' ? actionChoices(at.option).map(choice => (
            // "Send a new quote" (with why) or "Share your quote again".
            <Row key={choice.action} icon={choice.icon} title={choice.label} sub={choice.sub} onPress={() => choose(at.option, choice.action, dismiss)} />
          )) : options.map(option => {
            const line = quoteOptionLine(option, file);
            if (!line) return null;
            return (
              <Row key={option.requestId} icon={line.icon} title={quoteOptionTitle(option)} sub={line.sub}
                onPress={() => next(option, requestStep(option, file), dismiss)} />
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
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={sub ? `${title}. ${sub}` : title}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.press : 'transparent' }]}>
      <View style={[styles.icon, { backgroundColor: t.tint }]}><Icon name={icon} size={19} color={t.link} strokeWidth={2.1} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.bodyStrong, { color: t.ink }]}>{title}</Text>
        {sub ? <Text style={[type.sub, { color: t.link, marginTop: 1 }]}>{sub}</Text> : null}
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
