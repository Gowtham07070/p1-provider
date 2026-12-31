import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { friendlyError, normalizeApiError } from '@/services/api';
import { inquiries, quotations } from '@/services/client';
import { partnerMessaging } from '@/services/partner-messaging';
import { blockFromError, blockedNotice } from '@/services/chat-actions.mjs';
import { REPLACES_NOTE, answerLost, hasQuoteCard, replacesOpenQuote, sendFailure, sentAfterFailure } from '@/services/quote-chat.mjs';
import { heldQuoteFile, releaseQuoteFile } from '@/services/quote-files.mjs';
import { isUUID } from '@/services/provider-readiness.mjs';
import type { PickedProviderFile } from '@/services/provider-media';
import { quoteDocuments, type QuoteDocument, type QuoteUploadStep } from '@/services/quote-documents';
import {
  BALANCE_DAYS_BEFORE_EVENT, DEFAULT_PAYMENT_PLAN, DEFAULT_VALIDITY_DAYS, MAX_ITEMS, PAYMENT_PLANS, VALIDITY_PRESETS, cleanAmount, dayLabel, estimate, fileSize,
  isPdfQuote, planFromPolicy, planSummary, presetFor, quotePayload, quoteProblem, quoteTotalPaise, validUntilIn, type PaymentPlan, type QuoteMode,
} from '@/services/quote-form.mjs';
import { leadTitle } from '@/services/tab-view.mjs';
import type { Inquiry, Quotation } from '@/services/types';
import { Banner, Button, Cell, Chip, ChipRow, DateField, Field, Group, Icon, LoadError, Screen, SectionHeading, Segmented, inr, type, useTokens, type DateFieldHandle } from '@/ui';

type Line = { key: number; title: string; quantity: number; unitPrice: string };
type Step = 'saving' | QuoteUploadStep | 'sending';

// Upload PDF comes first and is chosen by default: most partners already have their own quotation document.
const MODES = [{ value: 'pdf', label: 'Upload PDF' }, { value: 'items', label: 'Enter details' }] as const;
const STEP_LABEL: Record<Step, string> = { saving: 'Saving…', uploading: 'Uploading PDF…', checking: 'Checking PDF…', attaching: 'Attaching PDF…', sending: 'Sending…' };
let nextKey = 1;
const blankLine = (): Line => ({ key: nextKey++, title: '', quantity: 1, unitPrice: '' });

/**
 * Create or revise a quote (v2). Two ways to quote: enter priced items, or upload your own PDF with the total the customer pays.
 * "Send to customer" saves the quote, uploads and attaches the PDF, and sends it, in one go; "Save as draft" keeps it to finish later.
 * Keystone calculates the final totals itself: the app only shows an estimate while typing.
 *
 * Opened from a chat with the customer (`conversationId`), sending posts the quote there as a card, and the form goes back to that chat
 * (a draft too, to be sent from there with Send quote). A revision from a chat's card may come with only the quote (`revisionOf`).
 * From the chat's Send quote, `mode` says how the partner chose to write a new quote (or a new version of one): 'pdf' opens the PDF picker
 * straight away, 'items' the details. From the chat's Document, `file` is the key of the PDF picked there (quote-files.mjs): the form opens
 * in PDF mode with it.
 *
 * A new version of a quote the customer has open (sent or viewed) replaces it, and while it is written they see theirs "being updated":
 * so it is sent in one go, with no "Save as draft". After a decline, a withdrawal or expiry a new version can be kept as a draft as usual.
 */
export default function QuotationForm() {
  const { inquiryId, revisionOf, conversationId, mode: askedMode, file: fileKey } = useLocalSearchParams<{ inquiryId: string; revisionOf?: string; conversationId?: string; mode?: string; file?: string }>();
  const chatId = isUUID(conversationId) ? conversationId! : null;
  // Only from a chat: elsewhere the form opens as it always has.
  const chosenMode: QuoteMode | null = chatId && (askedMode === 'pdf' || askedMode === 'items') ? askedMode : null;
  const [handed] = useState(() => (chatId ? heldQuoteFile(fileKey) : null));
  useEffect(() => () => releaseQuoteFile(fileKey), [fileKey]);
  // The mode to open in, when the chat chose it: a PDF picked there is the quote.
  const opening: QuoteMode | null = handed ? 'pdf' : chosenMode;
  const t = useTokens();
  const [inquiry, setInquiry] = useState<Inquiry>();
  const [source, setSource] = useState<Quotation>();
  const [attached, setAttached] = useState<QuoteDocument[]>([]);
  const [mode, setMode] = useState<QuoteMode>(opening ?? 'pdf');
  const [items, setItems] = useState<Line[]>(() => [blankLine()]);
  const [total, setTotal] = useState('');
  const [validUntil, setValidUntil] = useState(() => validUntilIn(DEFAULT_VALIDITY_DAYS));
  const [customDate, setCustomDate] = useState(false);
  const [tax, setTax] = useState('');
  const [discount, setDiscount] = useState('');
  const [showAdjust, setShowAdjust] = useState(false);
  const [inclusions, setInclusions] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>(DEFAULT_PAYMENT_PLAN);
  const [customAdvance, setCustomAdvance] = useState('');
  const [cancellationTerms, setCancellationTerms] = useState('');
  const [showTerms, setShowTerms] = useState(false);
  const [pdf, setPdf] = useState<(PickedProviderFile & { size?: number | null }) | null>(handed);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [touched, setTouched] = useState(false);
  const submitting = useRef(false);
  // "Pick a date" opens the calendar of the date field it shows, once that field is on screen.
  const validityField = useRef<DateFieldHandle>(null);
  const [pickValidity, setPickValidity] = useState(0);
  useEffect(() => { if (pickValidity) validityField.current?.open(); }, [pickValidity]);

  useEffect(() => {
    const controller = new AbortController();
    const quoteLoad = revisionOf ? quotations.get(revisionOf, { signal: controller.signal }) : Promise.resolve(undefined);
    Promise.all([
      // Without the request (a revision from a chat's quote card), it is the quote's own.
      inquiryId ? inquiries.get(inquiryId, { signal: controller.signal })
        : quoteLoad.then(quote => { if (!quote?.inquiryId) throw new Error('This enquiry is unavailable.'); return inquiries.get(quote.inquiryId, { signal: controller.signal }); }),
      quoteLoad,
      revisionOf ? quoteDocuments.list(revisionOf, controller.signal).catch(() => []) : Promise.resolve([]),
    ]).then(([nextInquiry, quote, docs]) => {
      if (controller.signal.aborted) return;
      setInquiry(nextInquiry);
      setAttached(docs);
      // A whole event (an event manager request): start with one line per service, ready for prices (in PDF mode too, if switched).
      if (!quote && nextInquiry.groupRole === 'MANAGER' && nextInquiry.bundle?.length) {
        setMode(opening ?? 'items');
        setItems(nextInquiry.bundle.map(service => ({ key: nextKey++, title: service.title, quantity: 1, unitPrice: '' })));
        return;
      }
      if (!quote) return;
      // A revision starts from the current version, in the same way it was made (or as a PDF quote, with a PDF picked in the chat).
      setSource(quote);
      const fromPdf = isPdfQuote(quote);
      setMode(opening ?? (fromPdf ? 'pdf' : 'items'));
      if (fromPdf) setTotal(cleanAmount(quote.items[0]?.unitPrice));
      else setItems(quote.items.map(item => ({ key: nextKey++, title: item.title, quantity: item.quantity, unitPrice: cleanAmount(item.unitPrice) })));
      const day = quote.validUntil.slice(0, 10);
      const future = day > validUntilIn(0);
      setValidUntil(future ? day : validUntilIn(DEFAULT_VALIDITY_DAYS));
      setCustomDate(future && presetFor(day) === null);
      if (Number(quote.taxAmount) > 0) setTax(cleanAmount(quote.taxAmount));
      if (Number(quote.discountAmount) > 0) setDiscount(cleanAmount(quote.discountAmount));
      setShowAdjust(Number(quote.taxAmount) > 0 || Number(quote.discountAmount) > 0);
      setInclusions(quote.inclusions || ''); setExclusions(quote.exclusions || '');
      setPaymentTerms(quote.paymentTerms || ''); setCancellationTerms(quote.cancellationTerms || '');
      const plan = planFromPolicy(quote.paymentPolicy, Math.round(Number(quote.totalAmount) * 100));
      setPaymentPlan(plan.paymentPlan); setCustomAdvance(plan.customAdvance);
      setShowTerms(!!(quote.exclusions || quote.paymentTerms || quote.cancellationTerms || (!fromPdf && quote.inclusions)));
    }).catch((e) => { if (!controller.signal.aborted) setError(friendlyError(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [inquiryId,revisionOf,reload]);

  const dirty = touched || !!pdf;
  const busy = step !== null;
  const confirmExit = () => {
    if (!dirty || busy) { if (!busy) router.back(); return; }
    Alert.alert('Discard this quote?', 'What you entered will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  };
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { if (!dirty && !busy) return false; confirmExit(); return true; });
    return () => subscription.remove();
  }, [dirty, busy]);

  const edit = <T,>(set: (value: T) => void) => (value: T) => { set(value); setTouched(true); if (error) setError(''); };
  const update = (key: number, patch: Partial<Line>) => { setItems(current => current.map(item => item.key === key ? { ...item, ...patch } : item)); setTouched(true); if (error) setError(''); };
  const totals = useMemo(() => estimate(items, tax, discount), [items, tax, discount]);
  const hasPdf = !!pdf || attached.length > 0;
  const form = { mode, items, total, validUntil, tax, discount, hasPdf, inclusions, exclusions, paymentTerms, cancellationTerms,
    paymentPlan, customAdvance, eventDate: inquiry?.eventDate ?? null };
  const plan = planSummary(form);
  const problem = quoteProblem(form);
  // A new version of the quote the customer has open: it replaces theirs, so it goes out in one go (never left as a draft).
  const oneGo = !!source && replacesOpenQuote(source.status);

  const pickPdf = async () => {
    if (submitting.current) return;
    try {
      const chosen = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true, multiple: false });
      if (chosen.canceled) return;
      const asset = chosen.assets[0];
      if (!asset?.uri || !asset.name) return;
      if (asset.mimeType && asset.mimeType !== 'application/pdf') { setError('Choose a PDF file.'); return; }
      if (asset.size && asset.size > 10 * 1024 * 1024) { setError('This PDF is larger than 10 MB. Choose a smaller one.'); return; }
      setPdf({ uri: asset.uri, name: asset.name, size: asset.size, mimeType: asset.mimeType || 'application/pdf' });
      setTouched(true); setError('');
    } catch (cause) { setError(friendlyError(cause)); }
  };

  // "Upload your quotation (PDF)" in the chat: the PDF picker opens as soon as the form is on screen (once; cancelling it leaves the form).
  const autoPick = useRef(chosenMode === 'pdf' && !handed);
  useEffect(() => {
    if (loading || !inquiry || !autoPick.current) return;
    // After the screen has slid in: on iOS a picker presented during the push is taken away with it.
    const timer = setTimeout(() => { if (!autoPick.current) return; autoPick.current = false; void pickPdf(); }, Platform.OS === 'ios' ? 350 : 0);
    return () => clearTimeout(timer);
  }, [loading, inquiry]);

  const submit = async (send: boolean) => {
    if (submitting.current) return;
    submitting.current = true; setError('');
    let quoteId: string | null = null;
    let savedVersion = 0;
    // Whether the send step started: a failure before it (the PDF upload, say) leaves a draft, with nothing to read again.
    let sendTried = false;
    try {
      setStep('saving');
      const body = quotePayload(form);
      const quote = revisionOf ? await quotations.revise(revisionOf, body) : await quotations.create(inquiryId, body);
      quoteId = quote.id; savedVersion = quote.version;
      if (pdf) {
        await quoteDocuments.upload(quote.id, pdf, setStep);
        // A new PDF replaces the one the quote had: the customer sees only the current document.
        await Promise.all(attached.map(doc => quoteDocuments.remove(doc.id).catch(() => undefined)));
      }
      // From a chat, sending posts the quote there as a card (and sends it first); otherwise it is sent as before.
      sendTried = send;
      if (send && chatId) { setStep('sending'); await partnerMessaging.sendQuote(quote.id); }
      else if (send) { setStep('sending'); await quotations.send(quote.id); }
      // Back to the chat it came from, where the card now shows; otherwise the quote opens.
      if (chatId) router.dismissTo(`/conversations/${encodeURIComponent(chatId)}` as never);
      else router.replace(`/quotations/${quote.id}` as never);
    } catch (cause) {
      if (!quoteId) { setError(friendlyError(cause)); return; }
      // The quote is saved; only a later step failed, or its answer was lost. Failed before the send step (the PDF upload, say): a draft,
      // nothing to read again. Once it started, Keystone may have sent it before the chat step failed (a blocked chat, say), or done it all,
      // so the quote and (from a chat) the chat's newest messages are read again to say which: still a draft, it opens to add the PDF again
      // and send it; sent with its card in the chat, back there as usual; sent without it, back to the chat saying so (or, when the answer
      // was only lost, to look for it); neither read, a word that it can't be told yet.
      const id = quoteId;
      const [now, newest] = sendTried ? await Promise.all([
        quotations.get(id).catch(() => null),
        chatId ? partnerMessaging.messages(chatId).then(page => page.messages).catch(() => null) : Promise.resolve(null),
      ]) : [null, null];
      const block = blockFromError(cause);
      const said = sendFailure({
        sent: sentAfterFailure(sendTried, now), chat: !!chatId, carded: newest ? hasQuoteCard(newest, id, now?.version ?? savedVersion) : null,
        lost: answerLost(normalizeApiError(cause)), reason: block ? `${blockedNotice(block)?.title}.` : friendlyError(cause), pdf: !!pdf,
        // Replacing an open quote: left a draft, the customer sees theirs being updated and can't approve it until this one is sent.
        replacing: oneGo,
      });
      if (!said) { if (chatId) router.dismissTo(`/conversations/${encodeURIComponent(chatId)}` as never); return; }
      const open = chatId ? { pathname: '/quotations/[quotationId]', params: { quotationId: id, conversationId: chatId } } : `/quotations/${id}`;
      Alert.alert(said.title, said.body, [
        { text: said.button, onPress: () => {
          if (said.to === 'chat' && chatId) router.dismissTo(`/conversations/${encodeURIComponent(chatId)}` as never);
          else router.replace(open as never);
        } },
      ], { cancelable: false });
    } finally { submitting.current = false; setStep(null); }
  };

  const confirm = (send: boolean) => {
    if (!send && oneGo) return;
    if (problem) { setError(problem); return; }
    const what = mode === 'pdf' ? `${inr(total)} with your PDF` : `about ${inr(totals.total)}`;
    Alert.alert(
      send ? (chatId ? 'Send this quote in the chat?' : 'Send this quote to the customer?') : 'Save as a draft?',
      send ? `The customer can see it${chatId ? ' in your chat' : ''}, ${what}, right away.${oneGo ? ' It replaces the one they have.' : ''} Keystone will calculate the final total.`
        : `Only you can see a draft. Keystone will calculate the final total; send it when you’re ready${chatId ? ' with Send quote in the chat' : ''}.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: send ? 'Send' : 'Save draft', onPress: () => void submit(send) }],
    );
  };

  if (loading) return <Loading variant="form" label={revisionOf ? 'Loading your quote…' : 'Preparing your quote…'} />;
  if (!inquiry) return (
    <Screen header={{ kind: 'back', backLabel: 'Back' }}>
      <LoadError title="This quote didn’t load" error={error} fallback="This enquiry is unavailable." onRetry={()=>{setError('');setLoading(true);setReload((n)=>n+1)}} />
    </Screen>
  );

  const place = [inquiry.locality, inquiry.city].filter(Boolean).join(', ');
  const preset = presetFor(validUntil);
  const footer = (
    <View style={{ gap: 10 }}>
      {problem && !busy ? <Text accessibilityLiveRegion="polite" style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>{problem}</Text> : null}
      <Button label={step ? STEP_LABEL[step] : revisionOf ? 'Send revised quote' : chatId ? 'Send in chat' : 'Send to customer'} icon="send" busy={busy}
        disabled={busy || !!problem} onPress={() => confirm(true)} />
      {oneGo ? <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>{REPLACES_NOTE}</Text>
        : <Button label="Save as draft" variant="ghost" size="sm" disabled={busy || !!problem} onPress={() => confirm(false)} />}
    </View>
  );

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Cancel', onBack: confirmExit, title: source ? `Revise quote · v${source.version + 1}` : 'New quote', sub: [leadTitle(inquiry), place].filter(Boolean).join(' · ') }}
      footer={footer}
    >
      <Segmented options={MODES} value={mode} onChange={value => { setMode(value); setError(''); }} />
      <Text style={[type.sub, styles.lead, { color: t.secondary }]}>
        {mode === 'pdf' ? 'Already have a quotation? Upload it and enter its total. The customer opens your PDF in the app.' : 'Add what you’ll provide and its price. The total updates as you type.'}
      </Text>

      {error ? <View style={{ marginTop: 14 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}

      {mode === 'pdf' ? (
        <>
          <SectionHeading title="Your quotation PDF" />
          <PdfPicker pdf={pdf} attached={attached} disabled={busy} onPick={pickPdf} onClear={() => setPdf(null)} />

          <SectionHeading title="Total the customer pays" />
          <Field label="Total amount" hideLabel prefix="₹" value={total} onChangeText={edit((v: string) => setTotal(cleanAmount(v)))} keyboardType="decimal-pad"
            placeholder="0" editable={!busy} hint="Include tax. It must match the total on your PDF: the customer books and pays against this amount." />

          <SectionHeading title="Summary for the customer" />
          <Field label="Summary" hideLabel optional multiline lines={2} value={inclusions} onChangeText={edit(setInclusions)} editable={!busy} maxLength={2000}
            placeholder="For example: candid photography, two photographers, 6 hours" hint="Optional. Shown next to the PDF, so the customer sees the key points at a glance." />
        </>
      ) : (
        <>
          <SectionHeading title={`Items (${items.length})`} />
          <View style={{ gap: 10 }}>
            {items.map((item, index) => (
              <ItemCard key={item.key} item={item} index={index} canRemove={items.length > 1} disabled={busy}
                onChange={patch => update(item.key, patch)} onRemove={() => { setItems(current => current.filter(row => row.key !== item.key)); setTouched(true); }} />
            ))}
          </View>
          {items.length < MAX_ITEMS ? (
            <View style={{ marginTop: 10 }}>
              <Button label="Add another item" icon="plus" variant="secondary" size="sm" disabled={busy} onPress={() => { setItems(current => [...current, blankLine()]); setTouched(true); }} />
            </View>
          ) : null}

          <View style={[styles.totals, { backgroundColor: t.surface, borderColor: t.edge }]}>
            <TotalRow label="Subtotal" value={inr(totals.subtotal) || '₹0'} />
            {showAdjust ? (
              <>
                <TotalRow label="Tax" value={tax ? `+ ${inr(tax)}` : '—'} />
                <TotalRow label="Discount" value={discount ? `− ${inr(discount)}` : '—'} />
              </>
            ) : null}
            <View style={[styles.rule, { backgroundColor: t.separator }]} />
            <View style={styles.totalLine}>
              <Text style={[type.bodyStrong, { color: t.ink }]}>Estimated total</Text>
              <Text style={[styles.big, { color: t.ink }]}>{inr(totals.total) || '₹0'}</Text>
            </View>
            <Text style={[type.sub, { color: t.tertiary, marginTop: 4 }]}>Keystone confirms the final total when you save.</Text>
          </View>

          {showAdjust ? (
            <View style={[styles.pair, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}><Field label="Tax" prefix="₹" optional value={tax} onChangeText={edit((v: string) => setTax(cleanAmount(v)))} keyboardType="decimal-pad" placeholder="0" editable={!busy} /></View>
              <View style={{ flex: 1 }}><Field label="Discount" prefix="₹" optional value={discount} onChangeText={edit((v: string) => setDiscount(cleanAmount(v)))} keyboardType="decimal-pad" placeholder="0" editable={!busy} /></View>
            </View>
          ) : (
            <Toggle label="Add tax or discount" onPress={() => setShowAdjust(true)} disabled={busy} />
          )}
        </>
      )}

      {/* The payment plan: what the customer pays to confirm the booking, and when the rest is due. Keystone sets up the payments from it. */}
      <SectionHeading title="How the customer pays" />
      <ChipRow>
        {PAYMENT_PLANS.map(([value, label]) => (
          <Chip key={value} label={label} selected={paymentPlan === value} onPress={busy ? undefined : () => { setPaymentPlan(value); setTouched(true); setError(''); }} />
        ))}
      </ChipRow>
      {paymentPlan === 'custom' ? (
        <View style={{ marginTop: 12 }}>
          <Field testID="quote-advance" label="Advance when booking" prefix="₹" value={customAdvance} onChangeText={edit((v: string) => setCustomAdvance(cleanAmount(v)))}
            keyboardType="decimal-pad" placeholder="0" editable={!busy} hint="What the customer pays in the app to confirm the booking." />
        </View>
      ) : null}
      {plan ? (
        <View testID="quote-payment-plan" style={[styles.totals, { backgroundColor: t.surface, borderColor: t.edge }]}>
          <TotalRow label="When the customer books" value={inr(plan.advance) || '₹0'} />
          {plan.balance > 0 ? <TotalRow label={plan.dueDay ? `By ${dayLabel(plan.dueDay)} (${BALANCE_DAYS_BEFORE_EVENT} days before the event)` : 'The rest, before the event'} value={inr(plan.balance)} /> : null}
          <Text style={[type.sub, { color: t.tertiary, marginTop: 4 }]}>The customer pays the advance in the app to confirm the booking.</Text>
        </View>
      ) : quoteTotalPaise(form) > 0 ? null : (
        <Text style={[type.sub, { color: t.secondary, marginTop: 8 }]}>Enter the total to see what the customer pays when booking.</Text>
      )}

      <SectionHeading title="Valid until" trailing={dayLabel(validUntil) || undefined} />
      <ChipRow>
        {VALIDITY_PRESETS.map(days => (
          <Chip key={days} label={`${days} days`} selected={!customDate && preset === days} onPress={() => { setValidUntil(validUntilIn(days)); setCustomDate(false); setTouched(true); }} />
        ))}
        <Chip label="Pick a date" selected={customDate || preset === null} onPress={() => { setCustomDate(true); setPickValidity(n => n + 1); }} />
      </ChipRow>
      {customDate || preset === null ? (
        <View style={{ marginTop: 10 }}>
          {/* Picked from a calendar. The quote must stay valid past today, so the earliest day is tomorrow (the same rule as quoteProblem). */}
          <DateField ref={validityField} label="Valid until" hideLabel value={validUntil} min={validUntilIn(1)} disabled={busy}
            onChange={edit((day: string) => { setValidUntil(day); setCustomDate(true); })} />
        </View>
      ) : null}

      {mode === 'items' ? (
        showTerms ? (
          <>
            <SectionHeading title="Terms" />
            <View style={{ gap: 12 }}>
              <Field label="What’s included" optional multiline lines={2} value={inclusions} onChangeText={edit(setInclusions)} editable={!busy} maxLength={2000} placeholder="Setup, transport, cleanup…" />
              <Field label="Not included" optional multiline lines={2} value={exclusions} onChangeText={edit(setExclusions)} editable={!busy} maxLength={2000} placeholder="Venue charges, extra hours…" />
              <Field label="Payment notes" optional multiline lines={2} value={paymentTerms} onChangeText={edit(setPaymentTerms)} editable={!busy} maxLength={2000} placeholder="Anything else about payment, for example: cash for extra hours on the day" />
              <Field label="Cancellation terms" optional multiline lines={2} value={cancellationTerms} onChangeText={edit(setCancellationTerms)} editable={!busy} maxLength={2000} placeholder="What happens if the customer cancels" />
            </View>
          </>
        ) : <Toggle label="Add terms: what’s included, payment, cancellation" onPress={() => setShowTerms(true)} disabled={busy} />
      ) : null}

      {mode === 'items' ? (
        <>
          <SectionHeading title="Attach a PDF" trailing="Optional" />
          <PdfPicker pdf={pdf} attached={attached} disabled={busy} onPick={pickPdf} onClear={() => setPdf(null)} hint="A brochure, menu or your own quotation, for the customer to open." />
        </>
      ) : null}
    </Screen>
  );
}

/** One item: its name, then quantity (with − and +), unit price and the line's total. */
function ItemCard({ item, index, canRemove, disabled, onChange, onRemove }: { item: Line; index: number; canRemove: boolean; disabled: boolean; onChange: (patch: Partial<Line>) => void; onRemove: () => void }) {
  const t = useTokens();
  const line = estimate([item]).subtotal;
  return (
    <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.edge }]}>
      <View style={styles.cardTop}>
        <Text style={[type.sub, { color: t.secondary, fontWeight: '700', flex: 1 }]}>Item {index + 1}</Text>
        {canRemove ? (
          <Pressable onPress={onRemove} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove item ${index + 1}`}>
            <Icon name="x" size={18} color={t.tertiary} />
          </Pressable>
        ) : null}
      </View>
      <Field label={`Item ${index + 1} name`} hideLabel value={item.title} onChangeText={title => onChange({ title })} placeholder="For example: Stage decor with flowers" maxLength={200} editable={!disabled} />
      <View style={[styles.pair, { marginTop: 10, alignItems: 'center' }]}>
        <View style={[styles.qty, { borderColor: t.controlEdge }]}>
          <Pressable onPress={() => onChange({ quantity: Math.max(1, item.quantity - 1) })} disabled={disabled || item.quantity <= 1} hitSlop={6} accessibilityRole="button" accessibilityLabel="One less" style={styles.qtyBtn}>
            <Text style={[styles.qtySign, { color: item.quantity <= 1 ? t.tertiary : t.link }]}>−</Text>
          </Pressable>
          <Text accessibilityLabel={`Quantity ${item.quantity}`} style={[type.bodyStrong, styles.qtyValue, { color: t.ink }]}>{item.quantity}</Text>
          <Pressable onPress={() => onChange({ quantity: Math.min(100000, item.quantity + 1) })} disabled={disabled} hitSlop={6} accessibilityRole="button" accessibilityLabel="One more" style={styles.qtyBtn}>
            <Text style={[styles.qtySign, { color: t.link }]}>+</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Price each" hideLabel prefix="₹" value={item.unitPrice} onChangeText={value => onChange({ unitPrice: cleanAmount(value) })} keyboardType="decimal-pad" placeholder="Price each" editable={!disabled} />
        </View>
      </View>
      {line > 0 && item.quantity > 1 ? <Text style={[type.sub, { color: t.secondary, marginTop: 8, textAlign: 'right' }]}>{item.quantity} × {inr(item.unitPrice)} = {inr(line)}</Text> : null}
    </View>
  );
}

/** The PDF: a dashed tile to choose one, or the chosen (or already attached) file with Change and Remove. */
function PdfPicker({ pdf, attached, disabled, onPick, onClear, hint }: { pdf: (PickedProviderFile & { size?: number | null }) | null; attached: QuoteDocument[]; disabled: boolean; onPick: () => void; onClear: () => void; hint?: string }) {
  const t = useTokens();
  const current = attached[0];
  if (pdf) return (
    <Group>
      <Cell icon="doc" title={pdf.name} sub={[fileSize(pdf.size ?? 0), 'Uploads when you save'].filter(Boolean).join(' · ')}
        trailing={<View style={styles.pair}><Button label="Change" variant="ghost" size="sm" disabled={disabled} onPress={onPick} /><Button label="Remove" variant="ghost" size="sm" disabled={disabled} onPress={onClear} /></View>} />
    </Group>
  );
  if (current) return (
    <Group>
      <Cell icon="doc" title={current.displayName || 'Quotation PDF'} sub={[fileSize(current.sizeBytes ?? 0), 'Attached'].filter(Boolean).join(' · ')}
        trailing={<Button label="Replace" variant="ghost" size="sm" disabled={disabled} onPress={onPick} />} />
    </Group>
  );
  return (
    <Pressable onPress={onPick} disabled={disabled} accessibilityRole="button" accessibilityLabel="Choose a PDF">
      {({ pressed }) => (
        <View style={[styles.drop, { borderColor: t.controlEdge, backgroundColor: pressed ? t.press : t.surface }]}>
          <View style={[styles.dropIcon, { backgroundColor: t.tint }]}><Icon name="upload" size={22} color={t.link} /></View>
          <Text style={[type.bodyStrong, { color: t.ink, marginTop: 10 }]}>Choose a PDF</Text>
          <Text style={[type.sub, { color: t.secondary, marginTop: 2, textAlign: 'center' }]}>{hint ?? 'Your quotation as a PDF, up to 10 MB'}</Text>
        </View>
      )}
    </Pressable>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  const t = useTokens();
  return (
    <View style={styles.totalLine}>
      <Text style={[type.sub, { color: t.secondary }]}>{label}</Text>
      <Text style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{value}</Text>
    </View>
  );
}

/** A quiet "+ Add …" row that opens an optional section. */
function Toggle({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTokens();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.6 }]}>
      <Icon name="plus" size={16} color={t.link} />
      <Text style={[type.sub, { color: t.link, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 10, marginHorizontal: 2, lineHeight: 19 },
  card: { borderWidth: 1, borderRadius: 16, padding: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  pair: { flexDirection: 'row', gap: 10 },
  qty: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, height: 52 },
  qtyBtn: { width: 40, height: 50, alignItems: 'center', justifyContent: 'center' },
  qtySign: { fontSize: 22, fontWeight: '600' },
  qtyValue: { minWidth: 28, textAlign: 'center' },
  totals: { borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 16, gap: 6 },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  big: { fontSize: 22, fontWeight: '800' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12, marginTop: 6 },
  drop: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: 16, paddingVertical: 22, paddingHorizontal: 16, alignItems: 'center' },
  dropIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
