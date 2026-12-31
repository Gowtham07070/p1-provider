import * as DocumentPicker from 'expo-document-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError, normalizeApiError } from '@/services/api';
import { inquiries, quotations, type QuoteChangeRequest } from '@/services/client';
import { MessageCustomerButton } from '@/components/MessageCustomerButton';
import { partnerMessaging } from '@/services/partner-messaging';
import { blockFromError, blockedNotice } from '@/services/chat-actions.mjs';
import { isUUID } from '@/services/provider-readiness.mjs';
import {
  DRAFT_LAPSED, NEW_QUOTE, QUOTE_NOT_IN_CHAT, QUOTE_SENT_CHECK, QUOTE_UNCONFIRMED, answerLost, chatSendOutcome, declinedLabel, draftLapsed, hasQuoteCard, quoteAgain,
  quoteSendProblem, requestIsClosed,
} from '@/services/quote-chat.mjs';
import { quoteDocuments, type QuoteDocument, type QuoteUploadStep } from '@/services/quote-documents';
import { fileSize, isPdfQuote } from '@/services/quote-form.mjs';
import { quotePlanRows, quoteStatus, quoteValidity } from '@/services/quote-view.mjs';
import { leadTitle } from '@/services/tab-view.mjs';
import type { Inquiry, Quotation } from '@/services/types';
import { Banner, Button, Cell, Group, Icon, LoadError, Screen, SectionHeading, Tag, inr, shortDate, type, useTokens } from '@/ui';

const CLOSED = ['SELECTED', 'REJECTED', 'SUPERSEDED', 'WITHDRAWN', 'EXPIRED'];
const UPLOAD_LABEL: Record<QuoteUploadStep, string> = { uploading: 'Uploading PDF…', checking: 'Checking PDF…', attaching: 'Attaching PDF…' };

/**
 * One quote (v2): where it stands and its total first, then the PDF (open, add or replace it), the items, the terms and the earlier
 * versions. The next step sits in the bar at the bottom: send a draft; send a new quote (a new version) after one was declined, withdrawn
 * or expired, while Keystone takes one (`revisable`); or withdraw a sent quote (a new one in its place goes from the chat's Send quote).
 * Opened from a chat (`conversationId`: its quote card, or Send quote for a draft), sending posts the quote in that chat as a card and goes
 * back to it, and a new version goes back to it once sent.
 */
export default function QuotationDetail() {
  const { quotationId, conversationId } = useLocalSearchParams<{ quotationId: string; conversationId?: string }>();
  const chatId = isUUID(conversationId) ? conversationId : null;
  const t = useTokens();
  const { user } = useAuth();
  const [data, setData] = useState<Quotation>();
  const [inquiry, setInquiry] = useState<Inquiry>();
  const [docs, setDocs] = useState<QuoteDocument[]>([]);
  const [requests, setRequests] = useState<QuoteChangeRequest[]>([]);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<QuoteUploadStep | null>(null);
  const submitting = useRef(false);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const owner = user?.id;
    quotations.get(quotationId, { signal: controller.signal }).then(async (next) => {
      const [nextInquiry, nextDocs, nextRequests] = await Promise.all([
        inquiries.get(next.inquiryId, { signal: controller.signal }).catch(() => undefined),
        quoteDocuments.list(next.id, controller.signal).catch(() => []),
        quotations.changeRequests(next.id, { signal: controller.signal }).catch(() => [] as QuoteChangeRequest[]),
      ]);
      if (!controller.signal.aborted && owner === user?.id) { setData(next); setInquiry(nextInquiry); setDocs(nextDocs); setRequests(Array.isArray(nextRequests) ? nextRequests : []); }
    }).catch((e) => { if (!controller.signal.aborted) setError(friendlyError(e)); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [quotationId, user?.id, reload]));

  const refresh = () => { setRefreshing(true); setReload((n) => n + 1); };

  /**
   * Why sending or withdrawing failed, in words: a draft whose date has passed says what to do. From a chat, the quote and the chat's newest
   * messages are read again: it all went through and only the answer was lost (null: back to the chat, as when it works); Keystone sent it
   * but refused its card (a blocked chat, say); sent, but the answer was lost before its card was seen; or nothing could be read.
   */
  const failure = async (kind: 'send' | 'withdraw', cause: unknown): Promise<string | null> => {
    const problem = normalizeApiError(cause);
    if (kind === 'send') {
      const lapsedNow = quoteSendProblem(problem);
      if (lapsedNow) return lapsedNow;
      if (chatId) {
        const [now, newest] = await Promise.all([
          quotations.get(quotationId).catch(() => undefined),
          partnerMessaging.messages(chatId).then(page => page.messages).catch(() => null),
        ]);
        const outcome = chatSendOutcome({ sent: now ? now.status !== 'DRAFT' : null, chat: true, carded: now && newest ? hasQuoteCard(newest, quotationId, now.version) : null, lost: answerLost(problem) });
        if (outcome === 'IN_CHAT') return null;
        if (outcome === 'SENT_CHECK') return QUOTE_SENT_CHECK;
        if (outcome === 'CARD_MISSING') {
          const block = blockFromError(problem);
          return `${QUOTE_NOT_IN_CHAT} ${block ? `${blockedNotice(block)?.title}.` : 'Share it again with Send quote in the chat.'}`;
        }
        if (outcome === 'UNKNOWN') return `${QUOTE_UNCONFIRMED} ${friendlyError(cause)}`;
      }
    }
    return friendlyError(cause);
  };

  const action = (kind: 'send' | 'withdraw') => Alert.alert(
    kind === 'send' ? (chatId ? 'Send this quote in the chat?' : 'Send this quote to the customer?') : 'Withdraw this quote?',
    kind === 'send' ? `The customer can see it${chatId ? ' in your chat' : ''}, and open your PDF, right away.` : `The customer can no longer approve it.${data?.revisable === true ? ' You can still send them a new quote later.' : ' You can’t undo this.'}`,
    [{ text: 'Cancel', style: 'cancel' }, {
      text: kind === 'send' ? 'Send' : 'Withdraw', style: kind === 'withdraw' ? 'destructive' : 'default', onPress: async () => {
        if (submitting.current) return;
        submitting.current = true; setBusy(true); setError('');
        try {
          if (kind === 'withdraw') await quotations.withdraw(quotationId);
          // From a chat: sent there as a card, and back to that chat, where the card now shows.
          else if (chatId) { await partnerMessaging.sendQuote(quotationId); router.dismissTo(`/conversations/${encodeURIComponent(chatId)}` as never); return; }
          else await quotations.send(quotationId);
          refresh();
        }
        catch (e) {
          const said = await failure(kind, e);
          if (said === null && chatId) { router.dismissTo(`/conversations/${encodeURIComponent(chatId)}` as never); return; }
          setError(said ?? friendlyError(e)); if (kind === 'send' || normalizeApiError(e).status === 409) refresh();
        }
        finally { submitting.current = false; setBusy(false); }
      },
    }],
  );

  const addPdf = async () => {
    if (!data || submitting.current) return;
    try {
      const chosen = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'], copyToCacheDirectory: true, multiple: false });
      if (chosen.canceled || !chosen.assets[0]?.uri) return;
      const asset = chosen.assets[0];
      if (asset.size && asset.size > 10 * 1024 * 1024) { setError('This PDF is larger than 10 MB. Choose a smaller one.'); return; }
      submitting.current = true; setError('');
      await quoteDocuments.upload(data.id, { uri: asset.uri, name: asset.name, size: asset.size, mimeType: asset.mimeType || 'application/pdf' }, setUpload);
      // On a PDF quote the new file replaces the old one, so the customer only ever sees the current document.
      if (isPdfQuote(data)) await Promise.all(docs.map(doc => quoteDocuments.remove(doc.id).catch(() => undefined)));
      setDocs(await quoteDocuments.list(data.id));
    } catch (e) { setError(friendlyError(e)); }
    finally { submitting.current = false; setUpload(null); }
  };

  const open = async (doc: QuoteDocument) => {
    try { if (!(await quoteDocuments.open(doc.id))) Alert.alert('Can’t open the PDF here', 'Keystone couldn’t make a link to this file right now. Try again in a moment.'); }
    catch (e) { Alert.alert('Can’t open the PDF', friendlyError(e)); }
  };

  if (!data && !error) return <Loading variant="detail" label="Loading quote…" />;
  if (!data) return (
    <Screen header={{ kind: 'back', backLabel: 'Back' }}>
      <LoadError title="This quote didn’t load" error={error} fallback="It may no longer be available." onRetry={refresh} />
    </Screen>
  );

  const [label, tone] = quoteStatus(data.status);
  const pdfQuote = isPdfQuote(data);
  const plan = quotePlanRows(data.paymentPolicy);
  const open_ = !CLOSED.includes(data.status);
  const draft = data.status === 'DRAFT';
  // The customer closed or cancelled the request: an open quote (or draft) on it can no longer be sent, approved or revised.
  const closedRequest = open_ && requestIsClosed(inquiry);
  const missingPdf = pdfQuote && !docs.length;
  // A draft whose valid-until date has passed: Keystone won't send it until the date is moved (Edit quote).
  const lapsed = draftLapsed(data);
  const validity = quoteValidity(data);
  const earlier = (data.versions ?? []).filter(v => v.version !== data.version);
  const revise = () => router.push({ pathname: '/quotations/create', params: { inquiryId: data.inquiryId, revisionOf: data.id, ...(chatId ? { conversationId: chatId } : {}) } } as never);
  const working = busy || !!upload;
  // The customer's open request for changes to the version they were sent: answered with a revised quote.
  const asked = !draft && open_ ? requests.find(request => request.state === 'OPEN') : undefined;
  // A new quote on the request (the same revise form): it replaces an open quote, or follows one declined, withdrawn or expired. Offered
  // only when Keystone says one can be sent now (the quote's own `revisable`), never from its status alone: not once approved or another
  // vendor's quote was approved, nor on a closed request, nor from an older server that leaves it out.
  const again = quoteAgain(data.status, data.revisable);

  const footer = !open_ ? (again?.offer ? (
    // Declined, withdrawn or expired is not the end: a new quote can follow it.
    <View style={{ gap: 8 }}>
      <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>{again.line}</Text>
      <Button label={NEW_QUOTE} icon="edit" disabled={working} onPress={revise} />
    </View>
  ) : undefined) : closedRequest ? (
    <Button label="Withdraw quote" variant="ghost" size="sm" disabled={working} onPress={() => action('withdraw')} />
  ) : draft ? (
    <View style={{ gap: 10 }}>
      <Button label={chatId ? 'Send in chat' : 'Send to customer'} icon="send" busy={busy} disabled={working || missingPdf || lapsed} onPress={() => action('send')} />
      <View style={styles.pair}>
        <Button label="Edit quote" variant="secondary" size="sm" block disabled={working} style={{ flex: 1 }} onPress={revise} />
        <Button label="Withdraw" variant="ghost" size="sm" block disabled={working} style={{ flex: 1 }} onPress={() => action('withdraw')} />
      </View>
    </View>
  ) : asked ? (
    <View style={{ gap: 10 }}>
      <Button label="Send a revised quote" icon="edit" disabled={working} onPress={revise} />
      <Button label="Withdraw quote" variant="ghost" size="sm" disabled={working} onPress={() => action('withdraw')} />
    </View>
  ) : (
    // Sent: the customer has it, so this version is fixed. It can be withdrawn here; a new quote in its place is sent from the chat's Send
    // quote (no button of its own here), said only while Keystone takes one.
    <View style={{ gap: 8 }}>
      <Text style={[type.sub, { color: t.secondary, textAlign: 'center' }]}>{`A sent quote can’t be edited.${again?.offer ? ' To send a new one, use Send quote in your chat with them.' : ''}`}</Text>
      <Button label="Withdraw quote" variant="ghost" size="sm" disabled={working} onPress={() => action('withdraw')} />
    </View>
  );

  return (
    <Screen
      header={{ kind: 'back', backLabel: 'Back', title: inquiry ? leadTitle(inquiry) : 'Your quote',
        sub: [`Version ${data.version}`, validity].filter(Boolean).join(' · '), right: <Tag label={label} tone={tone} /> }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]} />}
      footer={footer}
    >
      {error ? <View style={{ marginBottom: 12 }}><Banner tone="bad" icon="alert">{error}</Banner></View> : null}

      {closedRequest ? (
        <Banner tone="brand" icon="lock" title="Request closed">The customer closed or cancelled this request, so this quote can no longer be approved or changed.</Banner>
      ) : asked ? (
        <Banner tone="warn" icon="chat" title="The customer asked for changes">“{asked.note}” Send them a revised quote.</Banner>
      ) : missingPdf && open_ ? (
        <Banner tone="warn" icon="doc" title="Add your PDF">This quote is sent as a PDF, but no PDF is attached yet. Add it before sending.</Banner>
      ) : lapsed ? (
        <Banner tone="warn" icon="clock" title="Its date has passed">{DRAFT_LAPSED}</Banner>
      ) : draft ? (
        <Banner tone="warn" icon="edit" title="Not sent yet">Only you can see this draft. Send it when it’s ready.</Banner>
      ) : data.status === 'SENT' ? (
        <Banner tone="brand" icon="lock" title="Sent">The customer hasn’t opened it yet. A sent quote is fixed and can’t be edited.</Banner>
      ) : data.status === 'VIEWED' ? (
        <Banner tone="brand" icon="eye" title="The customer has seen your quote">They can approve it, or ask you for changes. A sent quote is fixed and can’t be edited.</Banner>
      ) : data.status === 'SELECTED' ? (
        <Banner tone="ok" icon="check" title="Approved">The customer chose your quote. Follow the booking in Bookings.</Banner>
      ) : data.status === 'REJECTED' ? (
        // Why the customer declined: the reason they picked, and their own words, if any.
        <Banner tone="brand" icon="x" title={declinedLabel(data.closureReasonCode)}>{data.closureReason?.trim() ? `“${data.closureReason.trim()}”` : 'The customer declined this quote.'}</Banner>
      ) : data.status === 'SUPERSEDED' ? (
        <Banner tone="brand" icon="info" title="Another quote chosen">The customer approved another vendor’s quote for this request.</Banner>
      ) : (
        <Banner tone="brand" icon="info" title="This quote is closed">It can no longer be approved.</Banner>
      )}

      <View style={[styles.totalCard, { backgroundColor: t.surface, borderColor: t.edge }]}>
        <Text style={[type.sub, { color: t.secondary }]}>{pdfQuote ? 'Total as per your PDF' : 'Total'}</Text>
        <Text style={[styles.total, { color: t.ink }]}>{inr(data.totalAmount)}</Text>
        {!pdfQuote && (Number(data.taxAmount) > 0 || Number(data.discountAmount) > 0) ? (
          <View style={{ marginTop: 10, gap: 4 }}>
            <Line label="Subtotal" value={inr(data.subtotal)} />
            {Number(data.taxAmount) > 0 ? <Line label="Tax" value={`+ ${inr(data.taxAmount)}`} /> : null}
            {Number(data.discountAmount) > 0 ? <Line label="Discount" value={`− ${inr(data.discountAmount)}`} /> : null}
          </View>
        ) : null}
      </View>
      {/* Questions about the quote, any time: the vendor's one chat with this customer. */}
      <MessageCustomerButton target={{ quotationId: data.id }} />

      <SectionHeading title={pdfQuote ? 'Quotation PDF' : 'Attached PDF'} trailing={docs.length > 1 ? String(docs.length) : undefined} />
      {docs.length ? (
        <Group>
          {docs.map(doc => (
            <Cell key={doc.id} icon="doc" title={doc.displayName || 'Quotation PDF'} sub={[fileSize(doc.sizeBytes ?? 0), doc.createdAt ? `Added ${shortDate(doc.createdAt)}` : null, 'Tap to open'].filter(Boolean).join(' · ')}
              onPress={() => void open(doc)} />
          ))}
        </Group>
      ) : (
        <Text style={[type.sub, { color: t.secondary, marginHorizontal: 2 }]}>{draft ? 'No PDF attached.' : 'No PDF was attached.'}</Text>
      )}
      {/* Only a draft's PDF can change: once sent, the customer has it as it was. */}
      {draft ? (
        <View style={{ marginTop: 10 }}>
          <Button label={upload ? UPLOAD_LABEL[upload] : docs.length && pdfQuote ? 'Replace PDF' : 'Add a PDF'} icon="upload" variant="secondary" size="sm"
            busy={!!upload} disabled={working} onPress={() => void addPdf()} />
        </View>
      ) : null}

      {!pdfQuote ? (
        <>
          <SectionHeading title={`Items (${data.items.length})`} />
          <Group>
            {data.items.map((item, index) => (
              <View key={item.id || `${item.title}-${index}`} style={styles.item}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[type.body, { color: t.ink }]}>{item.title}</Text>
                  <Text style={[type.sub, { color: t.secondary, marginTop: 2 }]}>{item.quantity} × {inr(item.unitPrice)}</Text>
                </View>
                <Text style={[type.bodyStrong, { color: t.ink }]}>{inr(item.total ?? Number(item.unitPrice) * item.quantity)}</Text>
              </View>
            ))}
          </Group>
        </>
      ) : null}

      {plan ? (
        <>
          <SectionHeading title="How the customer pays" />
          <Group>
            {plan.map(row => (
              <View key={row.label} style={styles.item}>
                <Text style={[type.body, { color: t.ink, flex: 1 }]}>{row.label}</Text>
                <Text style={[type.bodyStrong, { color: t.ink }]}>{inr(row.amount)}</Text>
              </View>
            ))}
          </Group>
        </>
      ) : null}

      {data.inclusions ? <Terms title={pdfQuote ? 'Summary for the customer' : 'What’s included'} value={data.inclusions} /> : null}
      {data.exclusions ? <Terms title="Not included" value={data.exclusions} /> : null}
      {data.paymentTerms ? <Terms title="Payment terms" value={data.paymentTerms} /> : null}
      {data.cancellationTerms ? <Terms title="Cancellation terms" value={data.cancellationTerms} /> : null}

      {earlier.length ? (
        <>
          <SectionHeading title="Earlier versions" />
          <Group>
            {earlier.map(v => (
              <View key={v.version} style={styles.item}>
                <Icon name="clock" size={18} color={t.tertiary} />
                <Text style={[type.body, { color: t.secondary, flex: 1 }]}>Version {v.version}{v.createdAt ? ` · ${shortDate(v.createdAt)}` : ''}</Text>
                <Text style={[type.body, { color: t.secondary }]}>{inr(v.totalAmount)}</Text>
              </View>
            ))}
          </Group>
        </>
      ) : null}
    </Screen>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const t = useTokens();
  return (
    <View style={styles.line}>
      <Text style={[type.sub, { color: t.secondary }]}>{label}</Text>
      <Text style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{value}</Text>
    </View>
  );
}

function Terms({ title, value }: { title: string; value: string }) {
  const t = useTokens();
  return (
    <>
      <SectionHeading title={title} />
      <Group><Text selectable style={[type.body, styles.terms, { color: t.ink }]}>{value}</Text></Group>
    </>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: 10 },
  totalCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginTop: 16 },
  total: { fontSize: 30, fontWeight: '800', marginTop: 2 },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  terms: { padding: 16, lineHeight: 23 },
});
