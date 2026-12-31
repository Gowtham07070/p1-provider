import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { mock } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as chatMedia from '../services/chat-media.mjs';
import * as readiness from '../services/provider-readiness.mjs';
import { previewText } from '../services/chat-view.mjs';
import { ConversationSocketManager } from '../realtime/conversation-manager.ts';
import {
  ASK_FOR_REQUEST, ASK_FOR_REQUEST_LINE, DECLINE_REASONS, DRAFT_LAPSED, NEW_QUOTE, NOTHING_TO_QUOTE, NO_NEW_QUOTE, NO_REQUEST_YET, QUOTE_ALREADY_SHARED, QUOTE_CARD_BODY,
  QUOTE_SENT_CHECK, QUOTE_UNCONFIRMED, QUOTE_WAYS, REPLACES_NOTE, REQUEST_ARRIVED, actionChoices, actionStep, alreadyInChat, answerLost, askOutcome, cardFigures,
  cardQuote, cardStatus, cardVersions, chatSendOutcome, chooseAction, currentQuotes, debounce, declineReason, declinedLabel, draftLapsed, fileQuoteChoices,
  endedQuote, hasQuoteCard, isLaterSummary, isQuoteCard, isQuoteChat, isQuotePreview, isWithdrawn, mergeQuotes, noQuoteNote, offersFileQuote, quoteActions, quoteAgain,
  quoteChoices, quoteControl, quoteNotice, quoteOptionAction, quoteOptionLine, quoteOptionTitle, quotePick, quoteRef, quoteSendProblem, quoteStep, replacesOpenQuote,
  requestIsClosed, requestStep, reviseChoice, sendFailure, sentAfterFailure, sheetStart,
} from '../services/quote-chat.mjs';
import { heldQuoteFile, holdQuoteFile, releaseQuoteFile } from '../services/quote-files.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const CHAT = '11111111-1111-4111-8111-111111111111';
const QUOTE = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';
const ME = 'partner-user', HER = 'customer-user';

/** A quotation as Keystone summarises it for the partner (here: sent, version 2, ₹70,000 on the default plan), read at `asOf`. */
const summary = (patch = {}) => ({
  status: 'SENT', version: 2, currency: 'INR', totalAmount: '70000.00', advanceAmountPaise: null, validUntil: '2027-01-12T23:59:59.000Z',
  items: [{ title: 'Stage decor', quantity: 1 }, { title: 'Lighting', quantity: 2 }, { title: 'Sound', quantity: 1 }], itemCount: 5,
  changeRequested: false, closureReasonCode: null, closureReason: null, asOf: '2026-12-31T10:00:00.000Z', ...patch,
});
const at = minute => `2026-12-31T10:${String(minute).padStart(2, '0')}:00.000Z`;
const ref = (version, quote, id = QUOTE) => ({ type: 'QUOTATION', id, label: `Quotation v${version}`, version, quote });
const card = (id, seq, version, quote, extra = {}) => ({ id, seq, senderId: ME, type: 'TEXT', body: QUOTE_CARD_BODY, card: 'QUOTE', createdAt: `2026-12-2${seq}T10:00:00Z`, references: [ref(version, quote)], ...extra });
const line = (id, seq, body, quote) => ({ id, seq, senderId: null, type: 'SYSTEM', body, createdAt: `2026-12-2${seq}T11:00:00Z`, references: [ref(quote.version, quote)] });

test('each quotation shows the summary Keystone read last (asOf), whatever order the messages hold or arrived in', () => {
  // The card is the oldest message but was read last (a reload after the line came in live): it is current.
  const messages = [line('n1', 3, 'Quote approved', summary({ status: 'SELECTED', asOf: at(1) })), card('c1', 1, 2, summary({ status: 'VIEWED', asOf: at(5) }))];
  assert.equal(currentQuotes(messages).get(QUOTE).status, 'VIEWED');
  assert.equal(currentQuotes([...messages].reverse()).get(QUOTE).status, 'VIEWED');
  // A summary without a time (an older server) is older than any with one.
  assert.equal(currentQuotes([card('c', 1, 2, summary({ status: 'SELECTED', asOf: undefined })), card('d', 0, 2, summary({ asOf: at(0) }))]).get(QUOTE).status, 'SENT');
  // Among summaries without a time, or read at the same moment, the newest message's wins, as before.
  const untimed = [card('a', 2, 2, summary({ status: 'VIEWED', asOf: undefined })), card('b', 1, 2, summary({ asOf: undefined }))];
  assert.equal(currentQuotes(untimed).get(QUOTE).status, 'VIEWED');
  const early = { ...card('a', 0, 2, summary({ asOf: undefined })), seq: null, createdAt: '2026-12-20T10:00:00Z' };
  const late = { ...card('b', 0, 2, summary({ status: 'VIEWED', asOf: undefined })), seq: null, createdAt: '2026-12-20T10:05:00Z' };
  assert.equal(currentQuotes([late, early]).get(QUOTE).status, 'VIEWED');
  // A withdrawn or hidden message, or one with no summary, says nothing about the quote, even read later.
  const later = summary({ status: 'REJECTED', asOf: at(9) });
  assert.equal(currentQuotes([card('c', 1, 2, summary()), { ...line('w', 2, 'Quote declined', later), withdrawnAt: '2026-12-22T00:00:00Z' }]).get(QUOTE).status, 'SENT');
  assert.equal(currentQuotes([card('c', 1, 2, summary()), { ...line('w', 2, 'Quote declined', later), deliveryStatus: 'WITHDRAWN' }]).get(QUOTE).status, 'SENT');
  assert.equal(currentQuotes([card('c', 1, 2, summary()), card('d', 2, 2, null)]).get(QUOTE).status, 'SENT');
  assert.equal(currentQuotes(null).size, 0);
});

test('Keystone’s read of the chat’s quotes keeps every card current, and an answer read earlier never undoes a later one', () => {
  const page = [card('c1', 1, 2, summary({ asOf: at(1) }))];
  // The card far up the chat is not on the page; the chat's own read (GET …/quotes) says it was viewed.
  const server = mergeQuotes(new Map(), { [QUOTE]: summary({ status: 'VIEWED', asOf: at(2) }), [OTHER]: summary({ status: 'DRAFT', version: 3, asOf: at(2) }) });
  const quotes = currentQuotes(page, server);
  assert.equal(quotes.get(QUOTE).status, 'VIEWED');
  assert.equal(quotes.get(OTHER).status, 'DRAFT');
  // A page read after that wins over it again.
  assert.equal(currentQuotes([card('c1', 1, 2, summary({ status: 'SELECTED', asOf: at(3) }))], server).get(QUOTE).status, 'SELECTED');
  // Two reads answered out of order: the older answer, arriving last, changes nothing (and the same Map comes back).
  const newer = mergeQuotes(server, { [QUOTE]: summary({ status: 'SELECTED', asOf: at(6) }) });
  assert.equal(newer.get(QUOTE).status, 'SELECTED');
  assert.equal(mergeQuotes(newer, { [QUOTE]: summary({ status: 'VIEWED', asOf: at(4) }) }), newer);
  // Read at the same moment: the one that arrived last is kept.
  assert.equal(mergeQuotes(newer, { [QUOTE]: summary({ status: 'EXPIRED', asOf: at(6) }) }).get(QUOTE).status, 'EXPIRED');
  // Not a summary, or not a quotation id: ignored.
  assert.equal(mergeQuotes(newer, { [QUOTE]: null, '': summary({ asOf: at(9) }), x: 'SENT' }), newer);
  assert.equal(mergeQuotes(null, null).size, 0);
  assert.equal(isLaterSummary(summary({ asOf: undefined }), null), true);
  assert.equal(isLaterSummary(null, summary()), false);
  // A card reads the current summary, else the one it came with (unless its own was read later).
  assert.equal(cardQuote(quoteRef(page[0]), quotes).status, 'VIEWED');
  assert.equal(cardQuote(ref(1, summary({ asOf: at(1) })), new Map()).status, 'SENT');
  assert.equal(cardQuote(ref(2, summary({ status: 'EXPIRED', asOf: at(8) })), quotes).status, 'EXPIRED');
  assert.equal(cardQuote(null, quotes), null);
});

test('only Keystone’s card message is a quote card: never a withdrawn one, a line about a quote, or text that only looks like one', () => {
  assert.equal(isQuoteCard(card('c', 1, 2, summary())), true);
  // Withdrawn live (only its time arrives; the row keeps its references), or as read again (no card, no references).
  assert.equal(isQuoteCard({ ...card('c', 1, 2, summary()), withdrawnAt: '2026-12-22T00:00:00Z' }), false);
  assert.equal(isQuoteCard({ ...card('c', 1, 2, summary()), deliveryStatus: 'WITHDRAWN' }), false);
  assert.equal(isQuoteCard({ ...card('c', 1, 2, summary()), card: null, references: [] }), false);
  assert.equal(isWithdrawn({ moderationHiddenAt: '2026-12-22T00:00:00Z' }), true);
  assert.equal(isWithdrawn(card('c', 1, 2, summary())), false);
  assert.equal(isQuoteCard(line('n', 2, 'Quote approved', summary())), false);
  assert.equal(isQuoteCard({ id: 'x', body: QUOTE_CARD_BODY, senderId: HER }), false);
  assert.equal(quoteRef({ references: [{ type: 'BOOKING', id: 'b' }] }), null);
});

test('the card reads the customer’s answer: Sent, Viewed, Approved, Changes asked (with Revise), Expired, Withdrawn, another quote chosen', () => {
  const words = patch => { const s = cardStatus({ version: 2 }, summary(patch)); return [s.label, s.tone, s.revise, s.reviseLabel]; };
  assert.deepEqual(words({}), ['Sent', 'brand', false, '']);
  assert.deepEqual(words({ status: 'VIEWED' }), ['Viewed', 'brand', false, '']);
  assert.deepEqual(words({ status: 'SELECTED' }), ['Approved', 'ok', false, '']);
  assert.deepEqual(words({ status: 'VIEWED', changeRequested: true }), ['Changes asked', 'warn', true, 'Revise']);
  // Expired or withdrawn need not be the end: while Keystone takes a new quote (revisable), the card's button reads "Send a new quote".
  assert.deepEqual(words({ status: 'EXPIRED', revisable: true }), ['Expired', 'neutral', true, 'Send a new quote']);
  assert.deepEqual(words({ status: 'WITHDRAWN', revisable: true }), ['Withdrawn', 'neutral', true, 'Send a new quote']);
  // Never from the status alone: revisable false, or left out (an older server), offers nothing.
  for (const status of ['EXPIRED', 'WITHDRAWN']) {
    assert.deepEqual(words({ status, revisable: false }).slice(2), [false, ''], `${status}, revisable false`);
    assert.deepEqual(words({ status }).slice(2), [false, ''], `${status}, revisable missing`);
  }
  assert.deepEqual(words({ status: 'SUPERSEDED' }).slice(2), [false, ''], 'another vendor’s quote was chosen: nothing more to send');
  // Approving may ask for the booking at once, or send the customer to pick the day first: the line holds either way.
  assert.equal(cardStatus({ version: 2 }, summary({ status: 'SELECTED' })).detail, 'Their booking request will show in Bookings.');
  // SUPERSEDED: the customer approved another vendor's quote for the same request (not a newer version of this one).
  const chosen = cardStatus({ version: 2 }, summary({ status: 'SUPERSEDED' }));
  assert.deepEqual([chosen.key, chosen.label, chosen.detail], ['OTHER_CHOSEN', 'Another quote chosen', 'The customer approved another vendor’s quote.']);
  // A quote that can't be shown says so, and offers nothing.
  assert.deepEqual([cardStatus({ version: 2 }, null).label, cardStatus({ version: 2 }, null).revise], ['Unavailable', false]);
});

test('a declined card says why, in the partner’s words for each of the customer’s reasons, with what the customer wrote', async () => {
  const declined = (code, reason = null) => cardStatus({ version: 2 }, summary({ status: 'REJECTED', closureReasonCode: code, closureReason: reason }));
  assert.equal(declined('PRICE', '  Too much for us ').label, 'Declined · Price is too high');
  // Declined reads in red.
  assert.equal(declined('PRICE', '').tone, 'bad');
  assert.equal(declined('PRICE', '  Too much for us ').note, 'Too much for us');
  assert.equal(declined('OTHER_VENDOR').label, 'Declined · They booked another vendor');
  assert.equal(declined('PLANS_CHANGED').label, 'Declined · Their plans changed');
  assert.equal(declined('NOT_A_FIT').label, 'Declined · Not what they need');
  assert.equal(declined('OTHER', 'We went with family').label, 'Declined · Other reason');
  assert.equal(declined(null).label, 'Declined');
  assert.equal(declined(null).note, '');
  assert.equal(declined('SOMETHING_NEW').label, 'Declined', 'a code this app does not know reads as no reason');
  assert.deepEqual(Object.keys(DECLINE_REASONS), ['PRICE', 'OTHER_VENDOR', 'PLANS_CHANGED', 'NOT_A_FIT', 'OTHER']);
  assert.equal(declineReason('toString'), '');
  assert.equal(declinedLabel('PRICE'), 'Declined · Price is too high');
  // Declined need not be final: the newest card offers a new quote while its summary says one can be sent (revisable).
  const offered = cardStatus({ version: 2 }, summary({ status: 'REJECTED', closureReasonCode: 'PRICE', revisable: true }));
  assert.deepEqual([offered.revise, offered.reviseLabel], [true, NEW_QUOTE]);
  assert.equal(NEW_QUOTE, 'Send a new quote');
  // The customer declined this quote and approved another vendor's: the quote stays REJECTED, but approving closed this partner's
  // invitation, so Keystone takes no new quote (revisable false) though the request is still open. No button.
  const lost = cardStatus({ version: 2 }, summary({ status: 'REJECTED', closureReasonCode: 'OTHER_VENDOR', requestOpen: true, revisable: false }));
  assert.deepEqual([lost.key, lost.label, lost.revise, lost.reviseLabel], ['DECLINED', 'Declined · They booked another vendor', false, '']);
  // An older server leaves revisable out (there declined is final): no button either.
  assert.deepEqual([declined('PRICE').revise, declined('PRICE').reviseLabel], [false, '']);
  // The same codes, in the same order, as the customer app's decline sheet (when it is in this checkout).
  const customer = await readFile(new URL('../../user/src/api/quote-chat.mjs', import.meta.url), 'utf8').catch(() => null);
  if (customer) {
    const sheet = customer.slice(customer.indexOf('export const DECLINE_REASONS'), customer.indexOf('];', customer.indexOf('export const DECLINE_REASONS')));
    assert.deepEqual([...sheet.matchAll(/code: '([A-Z_]+)'/g)].map(m => m[1]), Object.keys(DECLINE_REASONS));
  }
});

test('a card for an older version says it was replaced, or (the one just before it) that the next one is being written, and shows no figures of another version', () => {
  const replaced = cardStatus({ version: 1 }, summary({ status: 'VIEWED', version: 2, changeRequested: true }));
  assert.deepEqual([replaced.key, replaced.label, replaced.revise, replaced.current], ['REPLACED', 'Replaced', false, false]);
  assert.equal(replaced.detail, 'Version 2 replaced it.');
  // Approved, declined or closed later on, an older card still reads Replaced: the answer was to the newer version. Only the newest card
  // offers a new quote.
  assert.equal(cardStatus({ version: 1 }, summary({ status: 'REJECTED', closureReasonCode: 'PRICE' })).label, 'Replaced');
  assert.equal(cardStatus({ version: 1 }, summary({ status: 'REJECTED', closureReasonCode: 'PRICE' })).revise, false);
  assert.equal(cardStatus({ version: 1 }, summary({ status: 'EXPIRED' }), [1, 2]).revise, false);
  assert.equal(cardStatus({ version: 1 }, summary({ status: 'SUPERSEDED' })).label, 'Replaced');
  // The partner is writing version 3 (the customer sees UPDATING, the partner DRAFT): the v2 card says so; the v1 card was replaced by v2.
  for (const status of ['DRAFT', 'UPDATING']) {
    const drafting = cardStatus({ version: 2 }, summary({ status, version: 3 }));
    assert.deepEqual([drafting.key, drafting.label, drafting.detail, drafting.current], ['DRAFT', 'Draft in progress', 'Version 3 isn’t sent yet.', false]);
    const first = cardStatus({ version: 1 }, summary({ status, version: 3 }));
    assert.deepEqual([first.key, first.label, first.detail, first.revise], ['REPLACED', 'Replaced', 'Version 2 replaced it.', false]);
  }
  assert.equal(cardFigures({ version: 1 }, summary({ version: 2 })), null);
  assert.equal(cardFigures({ version: 2 }, summary({ status: 'DRAFT', version: 3 })), null);
  assert.equal(cardFigures({ version: 1 }, summary({ status: 'DRAFT', version: 3 })), null);
});

test('a draft edited before sending skips version numbers: the newest card in the chat is the one sent last, and an older card names the next card', () => {
  // v2 is in the chat; the partner saved v3 as a draft, then edited it (v4, still a draft). v3 never reached the customer.
  const messages = [card('c2', 2, 2, summary({ status: 'DRAFT', version: 4 })), card('c1', 1, 1, summary({ version: 1, asOf: at(0) }))];
  const versions = cardVersions(messages);
  assert.deepEqual(versions.get(QUOTE), [1, 2]);
  const draft = summary({ status: 'DRAFT', version: 4 });
  const newest = cardStatus({ version: 2 }, draft, versions.get(QUOTE));
  assert.deepEqual([newest.key, newest.label, newest.detail], ['DRAFT', 'Draft in progress', 'Version 4 isn’t sent yet.']);
  const first = cardStatus({ version: 1 }, draft, versions.get(QUOTE));
  assert.deepEqual([first.key, first.detail], ['REPLACED', 'Version 2 replaced it.']);
  // The same for the customer's view of it (UPDATING).
  assert.equal(cardStatus({ version: 2 }, summary({ status: 'UPDATING', version: 4 }), [1, 2]).key, 'DRAFT');
  // Then v4 is sent: its card arrives, v2 reads Replaced by v4, and v1 by v2.
  const sent = summary({ version: 4 });
  assert.equal(cardStatus({ version: 2 }, sent, [1, 2, 4]).detail, 'Version 4 replaced it.');
  assert.equal(cardStatus({ version: 1 }, sent, [1, 2, 4]).detail, 'Version 2 replaced it.');
  // v4 sent but its card not here yet: the newest card says the current version replaced it.
  assert.equal(cardStatus({ version: 2 }, sent, [1, 2]).detail, 'Version 4 replaced it.');
  // Withdrawn cards, lines about a quote and cards of other quotations don't count.
  const mixed = [
    { ...card('w', 5, 5, summary()), withdrawnAt: '2026-12-25T00:00:00Z' }, line('n', 4, 'Quote approved', summary()),
    { ...card('o', 3, 7, summary()), references: [ref(7, summary(), OTHER)] }, card('c2', 2, 2, summary()), card('c2b', 1, 2, summary()),
  ];
  assert.deepEqual([...cardVersions(mixed)], [[OTHER, [7]], [QUOTE, [2]]]);
  assert.equal(cardVersions(null).size, 0);
});

test('an open quote on a request the customer closed or cancelled reads “Request closed”, with no Revise; a final answer still reads as it was', () => {
  const closed = patch => cardStatus({ version: 2 }, summary({ requestOpen: false, ...patch }), [2]);
  for (const patch of [{}, { status: 'VIEWED' }, { status: 'VIEWED', changeRequested: true }]) {
    const status = closed(patch);
    assert.deepEqual([status.key, status.label, status.detail, status.revise], ['REQUEST_CLOSED', 'Request closed', 'The customer closed or cancelled the request.', false]);
  }
  // Its figures still show: they are what the customer was sent.
  assert.equal(cardFigures({ version: 2 }, summary({ requestOpen: false }), Date.parse('2026-12-20T00:00:00Z')).total, 70000);
  // While a newer version was being written: the newest card says the request closed (no figures), older ones still read Replaced.
  const drafting = cardStatus({ version: 2 }, summary({ status: 'DRAFT', version: 3, requestOpen: false }), [1, 2]);
  assert.deepEqual([drafting.key, drafting.current], ['REQUEST_CLOSED', false]);
  assert.equal(cardStatus({ version: 1 }, summary({ status: 'UPDATING', version: 3, requestOpen: false }), [1, 2]).key, 'REPLACED');
  // Approved (the request then becomes a booking), declined, expired, withdrawn or another vendor chosen: read as before, but a closed
  // request takes no new quote.
  assert.equal(closed({ status: 'SELECTED' }).key, 'APPROVED');
  assert.equal(closed({ status: 'REJECTED' }).key, 'DECLINED');
  assert.equal(closed({ status: 'EXPIRED' }).key, 'EXPIRED');
  assert.equal(closed({ status: 'SUPERSEDED' }).key, 'OTHER_CHOSEN');
  for (const status of ['REJECTED', 'EXPIRED', 'WITHDRAWN']) assert.deepEqual([closed({ status, revisable: true }).revise, closed({ status, revisable: true }).reviseLabel], [false, ''], status);
  // An older server leaves requestOpen out: open.
  assert.equal(cardStatus({ version: 2 }, summary({ changeRequested: true })).revise, true);
  // The quote screen reads the request itself.
  assert.equal(requestIsClosed({ status: 'CLOSED' }), true);
  assert.equal(requestIsClosed({ status: 'CONVERTED' }), true);
  assert.equal(requestIsClosed({ status: 'QUOTATION_PENDING', withdrawnAt: '2026-12-30T00:00:00Z' }), true);
  assert.equal(requestIsClosed({ status: 'QUOTATION_PENDING' }), false);
  assert.equal(requestIsClosed(undefined), false);
});

test('the card’s figures: the total, the advance and balance (the default 30% when the quote has no plan of its own), the first items and validity', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const figures = cardFigures({ version: 2 }, summary(), now);
  assert.deepEqual(figures, { total: 70000, advance: 21000, balance: 49000, items: ['Stage decor', 'Lighting × 2', 'Sound'], more: 2, pdf: false, validity: 'Valid until 12 Jan' });
  assert.deepEqual(cardFigures({ version: 2 }, summary({ advanceAmountPaise: 3_500_000 }), now).advance, 35000);
  const full = cardFigures({ version: 2 }, summary({ advanceAmountPaise: 7_000_000 }), now);
  assert.deepEqual([full.advance, full.balance], [70000, 0]);
  // An advance larger than the total is not believed: the default plan applies.
  assert.equal(cardFigures({ version: 2 }, summary({ advanceAmountPaise: 9_000_000 }), now).advance, 21000);
  const pdf = cardFigures({ version: 2 }, summary({ items: [{ title: 'Total as per attached quotation (PDF)', quantity: 1 }], itemCount: 1 }), now);
  assert.deepEqual([pdf.pdf, pdf.items, pdf.more], [true, [], 0]);
  assert.equal(cardFigures({ version: 2 }, summary(), Date.parse('2027-02-01T00:00:00Z')).validity, 'Valid until 12 Jan (passed)');
  assert.equal(cardFigures({ version: 2 }, summary({ totalAmount: null }), now), null);
  assert.equal(cardFigures({ version: 2 }, null, now), null);
});

test('a line about a quote reads as a normal notice, with the reason when the customer declined', () => {
  const declined = summary({ status: 'REJECTED', closureReasonCode: 'PRICE', closureReason: 'Too much' });
  const notice = line('n', 3, 'Quote declined', declined);
  assert.equal(quoteNotice(notice), 'Quote declined: Price is too high');
  assert.equal(quoteNotice(line('n', 3, 'Quote declined', summary({ status: 'REJECTED' }))), 'Quote declined');
  assert.equal(quoteNotice(line('n', 3, 'Quote approved', summary({ status: 'SELECTED' }))), 'Quote approved');
  assert.equal(quoteNotice(line('n', 3, 'Changes asked on the quote', summary({ changeRequested: true }))), 'Changes asked on the quote');
  assert.equal(quoteNotice({ type: 'SYSTEM', body: 'Contact details hidden until booked' }), 'Contact details hidden until booked');
  // The current summary is used when given.
  assert.equal(quoteNotice(line('n', 3, 'Quote declined', summary({ status: 'REJECTED', asOf: at(0) })), new Map([[QUOTE, declined]])), 'Quote declined: Price is too high');
  assert.equal(quoteNotice({ body: null }), '');
});

test('Messages shows a quote card as “Quote sent” because Keystone says it is one; only an older server is matched by its text', () => {
  assert.equal(previewText({ lastMessage: { body: QUOTE_CARD_BODY, senderId: ME, card: 'QUOTE' } }, ME), 'Quote sent');
  // Keystone says it is not a card: the partner typed those words themselves.
  assert.equal(previewText({ lastMessage: { body: QUOTE_CARD_BODY, senderId: ME, card: null } }, ME), `You: ${QUOTE_CARD_BODY}`);
  // An older server leaves `card` out: the partner's own message with the card's text is taken for it.
  assert.equal(previewText({ lastMessage: { body: QUOTE_CARD_BODY, senderId: ME } }, ME), 'Quote sent');
  assert.equal(previewText({ lastMessage: { body: QUOTE_CARD_BODY, senderId: HER } }, ME), QUOTE_CARD_BODY);
  assert.equal(previewText({ lastMessage: { body: 'Hi', senderId: ME, card: null } }, ME), 'You: Hi');
  assert.equal(isQuotePreview({ body: QUOTE_CARD_BODY, senderId: ME }, null), false);
  assert.equal(isQuotePreview(null, ME), false);
});

const option = (action, quotation = { id: QUOTE, status: 'SENT', version: 2 }) => ({
  requestId: 'req-1', invitationId: 'inv-1', eventType: 'WEDDING', categoryId: null, eventDate: '2027-01-24T00:00:00.000Z', city: 'Bengaluru',
  locality: 'Indiranagar', guestCount: 200, quotation: action === 'CREATE' ? null : quotation, action,
});

test('the control beside the message box: Send quote while a request has something to do, “Ask them to send a request” with none at all, else nothing', () => {
  assert.equal(quoteControl({ canQuote: true, options: [option('NONE'), option('CREATE')] }), 'SEND');
  // No request between them at all.
  assert.equal(quoteControl({ canQuote: false, options: [] }), 'ASK');
  // Requests, every one done with (approved, another vendor chosen, closed): no control.
  assert.equal(quoteControl({ canQuote: false, options: [option('NONE'), option('NONE')] }), null);
  // Not known (not read yet, or an answer that makes no sense): no control.
  assert.equal(quoteControl(null), null);
  assert.equal(quoteControl({ canQuote: true }), null);
  assert.equal(quoteControl({ canQuote: true, options: [option('SHARE', null)] }), null);
  // When a tap finds nothing to do, it says why.
  assert.equal(noQuoteNote({ canQuote: false, options: [] }), NO_REQUEST_YET);
  assert.equal(noQuoteNote({ canQuote: false, options: [option('NONE')] }), NOTHING_TO_QUOTE);
  // The line it offers is short and polite, and asks for a request on Keystone.
  assert.equal(ASK_FOR_REQUEST, 'Ask them to send a request');
  assert.equal(ASK_FOR_REQUEST_LINE, 'Could you send me a request on Keystone? Then I can send you a quote here.');
  // Tapped after the customer sent a request (read again first): Send quote shows, with a word, instead of the line in the box.
  assert.equal(askOutcome(quoteControl({ canQuote: true, options: [option('CREATE')] })), 'NOTICE');
  assert.equal(askOutcome('ASK'), 'FILL');
  assert.equal(askOutcome(null), 'FILL', 'not read, or every request done with: the line still goes in the box');
  assert.equal(REQUEST_ARRIVED, 'They’ve sent you a request. Tap the receipt icon to send your quote.');
});

test('quote controls show only where this account is the chat’s vendor, never where it is the customer', () => {
  const chat = (patch = {}) => ({ type: 'DIRECT', access: 'participant', participants: [{ userId: ME, role: 'PROVIDER' }, { userId: HER, role: 'CUSTOMER' }], ...patch });
  assert.equal(isQuoteChat(chat(), ME), true);
  // The same account once wrote to another vendor as a customer: Keystone has no request of theirs to quote there.
  assert.equal(isQuoteChat(chat({ participants: [{ userId: ME, role: 'CUSTOMER' }, { userId: 'vendor', role: 'PROVIDER' }] }), ME), false);
  assert.equal(isQuoteChat(chat({ type: 'CUSTOMER_SUPPORT' }), ME), false);
  assert.equal(isQuoteChat(chat({ access: 'observer' }), ME), false);
  assert.equal(isQuoteChat(chat({ participants: undefined }), ME), false);
  assert.equal(isQuoteChat(chat(), null), false);
  assert.equal(isQuoteChat(undefined, ME), false);
});

test('Send quote offers only the requests with something to do, and each action takes its own step: a draft opens its own screen first', () => {
  const result = { canQuote: true, options: [option('CREATE'), option('NONE'), option('SEND'), option('REVISE'), option('SHARE'), option('SHARE', null), null] };
  assert.deepEqual(quoteChoices(result).map(o => o.action), ['CREATE', 'SEND', 'REVISE', 'SHARE']);
  assert.deepEqual(quoteChoices({ canQuote: false, options: [] }), []);
  assert.deepEqual(quoteChoices(null), []);

  assert.deepEqual(quoteStep(option('CREATE'), CHAT), { kind: 'form', params: { inquiryId: 'req-1', conversationId: CHAT } });
  assert.deepEqual(quoteStep(option('REVISE'), CHAT), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT } });
  // A draft is never posted from the chat directly: its screen checks its PDF and its date first.
  assert.deepEqual(quoteStep(option('SEND'), CHAT), { kind: 'open', quotationId: QUOTE });
  assert.deepEqual(quoteStep(option('SHARE'), CHAT), { kind: 'share', quotationId: QUOTE });
  assert.equal(quoteStep(option('NONE'), CHAT), null);
  assert.equal(quoteStep(option('SEND', null), CHAT), null);

  assert.equal(quoteOptionTitle(option('CREATE')), 'Wedding · Indiranagar, Bengaluru · Sun 24 Jan');
  assert.equal(quoteOptionTitle({ eventType: null, city: 'Mysuru' }), 'Event request · Mysuru');
  assert.deepEqual(quoteOptionAction(option('CREATE')), { label: 'Write a quote', icon: 'plus', why: '' });
  assert.equal(quoteOptionAction(option('SEND')).label, 'Send your draft');
  assert.equal(quoteOptionAction(option('REVISE')).why, 'They asked for changes');
  assert.equal(quoteOptionAction(option('REVISE', { id: QUOTE, status: 'EXPIRED', version: 1 })).why, 'It expired');
  assert.equal(quoteOptionAction(option('SHARE')).label, 'Share your quote again');
  assert.equal(quoteOptionAction(option('NONE')), null);
});

test('writing a new quote from the chat asks how, in the Send quote sheet: upload your own PDF (the picker opens) or enter the details', () => {
  // One request with no quote yet: the sheet opens at the choice of how. One with a quote: straight to it. Several: pick the request first.
  const only = option('CREATE');
  assert.deepEqual(quotePick([only]), { kind: 'sheet', options: [only] });
  assert.equal(sheetStart([only]), only);
  assert.deepEqual(quotePick([option('SEND')]), { kind: 'go', option: option('SEND') });
  // A new quote on the one request (after a decline, say) asks how too, the same as writing one.
  assert.deepEqual(quotePick([option('REVISE')]), { kind: 'sheet', options: [option('REVISE')] });
  assert.deepEqual(sheetStart([option('REVISE')]), option('REVISE'));
  const several = [option('CREATE'), { ...option('SEND'), requestId: 'req-2' }];
  assert.deepEqual(quotePick(several), { kind: 'sheet', options: several });
  assert.equal(sheetStart(several), null, 'several requests: pick the request first');
  assert.equal(sheetStart([only], 'pdf-key'), null, 'a PDF picked in the chat is the quote: no choice of how');
  assert.deepEqual(quotePick([]), { kind: 'none' });
  assert.deepEqual(quotePick(null), { kind: 'none' });
  // The two ways, in the sheet's words.
  assert.deepEqual(QUOTE_WAYS.map(way => [way.mode, way.label]), [['pdf', 'Upload your quotation (PDF)'], ['items', 'Enter the details']]);
  // Each opens the form in its mode, with the chat to go back to.
  assert.deepEqual(quoteStep(only, CHAT, { mode: 'pdf' }), { kind: 'form', params: { inquiryId: 'req-1', conversationId: CHAT, mode: 'pdf' } });
  assert.deepEqual(quoteStep(only, CHAT, { mode: 'items' }), { kind: 'form', params: { inquiryId: 'req-1', conversationId: CHAT, mode: 'items' } });
  assert.deepEqual(quoteStep(only, CHAT, { mode: 'other' }), { kind: 'form', params: { inquiryId: 'req-1', conversationId: CHAT } });
  // A new quote opens the revise form in the way picked; without one, it starts in the quote's own way.
  assert.deepEqual(quoteStep(option('REVISE'), CHAT, { mode: 'items' }), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT, mode: 'items' } });
  assert.deepEqual(quoteStep(option('REVISE'), CHAT, { mode: 'pdf' }).params.mode, 'pdf');
  assert.deepEqual(quoteStep(option('REVISE'), CHAT, { mode: 'other' }), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT } });
});

test('Keystone’s actions[]: every action a request allows, the main one first; an older server’s one action stands in for them', () => {
  const open = { ...option('SHARE'), actions: ['SHARE', 'REVISE'] };
  const asked = { ...option('REVISE'), actions: ['REVISE', 'SHARE'] };
  const declined = { ...option('REVISE', { id: QUOTE, status: 'REJECTED', version: 2 }), actions: ['REVISE'] };
  assert.deepEqual(quoteActions(open), ['SHARE', 'REVISE']);
  assert.deepEqual(quoteActions(asked), ['REVISE', 'SHARE']);
  assert.deepEqual(quoteActions(declined), ['REVISE']);
  // An older server: its one action.
  assert.deepEqual(quoteActions(option('SHARE')), ['SHARE']);
  assert.deepEqual(quoteActions(option('NONE')), []);
  // Approved, another chosen, closed: none (actions [] wins over a stray action).
  assert.deepEqual(quoteActions({ ...option('NONE'), actions: [] }), []);
  assert.deepEqual(quoteActions({ ...option('SHARE'), actions: [] }), []);
  // Unknown actions, repeats, and those that need a quote without one are left out.
  assert.deepEqual(quoteActions({ ...option('SHARE'), actions: ['SHARE', 'LATER', 'SHARE', 'REVISE'] }), ['SHARE', 'REVISE']);
  assert.deepEqual(quoteActions({ ...option('SHARE', null), actions: ['SHARE', 'REVISE'] }), []);
  assert.deepEqual(quoteActions(null), []);
  // The choices carry them, with the main one as `action`.
  const [choice] = quoteChoices({ canQuote: true, options: [{ ...open, action: 'LATER' }] });
  assert.deepEqual([choice.action, choice.actions], ['SHARE', ['SHARE', 'REVISE']]);
  // Declined is no longer final: Send quote shows for a request whose quote was declined (Keystone offers a new one).
  assert.equal(quoteControl({ canQuote: true, options: [declined] }), 'SEND');
  assert.equal(quoteControl({ canQuote: false, options: [{ ...declined, action: 'NONE', actions: [] }] }), null, 'an older server: nothing to do');
});

test('the Send quote sheet: a request that allows several things asks which; “Send a new quote” says why and asks how; one action keeps its step', () => {
  const open = { ...option('SHARE'), actions: ['SHARE', 'REVISE'] };
  const asked = { ...option('REVISE'), actions: ['REVISE', 'SHARE'] };
  const at = status => ({ ...option('REVISE', { id: QUOTE, status, version: 2 }), actions: ['REVISE'] });
  // What tapping a request does next.
  assert.equal(requestStep(open), 'actions');
  assert.equal(requestStep(asked), 'actions');
  assert.equal(requestStep(at('REJECTED')), 'ways');
  assert.equal(requestStep(option('CREATE')), 'ways');
  assert.equal(requestStep(option('SEND')), 'pick');
  assert.equal(requestStep(option('SHARE')), 'pick');
  assert.equal(requestStep(open, 'pdf-key'), 'pick', 'a PDF picked in the chat is the quote: nothing to ask');
  assert.deepEqual([actionStep('REVISE'), actionStep('CREATE'), actionStep('SHARE'), actionStep('SEND')], ['ways', 'ways', 'pick', 'pick']);
  // The only request: the sheet opens at its question; with one step only (share, send the draft), straight to it.
  assert.deepEqual(quotePick([open]), { kind: 'sheet', options: [open] });
  assert.equal(sheetStart([open]), open);
  assert.deepEqual(sheetStart([at('EXPIRED')]), at('EXPIRED'));
  assert.equal(quotePick([option('SHARE')]).kind, 'go');
  // The choices: "Send a new quote" with why under it, and "Share your quote again".
  assert.deepEqual(actionChoices(open), [
    { action: 'SHARE', label: 'Share your quote again', icon: 'refresh', sub: 'Posts the quote they have in this chat again' },
    { action: 'REVISE', label: 'Send a new quote', icon: 'edit', sub: 'Replaces the one they have' },
  ]);
  assert.deepEqual(actionChoices(asked).map(c => [c.label, c.sub]), [['Send a new quote', 'They asked for changes'], ['Share your quote again', 'Posts the quote they have in this chat again']]);
  // Why, for each state the quote is in.
  assert.equal(quoteOptionAction(at('REJECTED')).why, 'They declined it');
  assert.equal(quoteOptionAction(at('WITHDRAWN')).why, 'You withdrew it');
  assert.equal(quoteOptionAction(at('EXPIRED')).why, 'It expired');
  assert.equal(quoteOptionAction(open, false, 'REVISE').why, 'Replaces the one they have');
  assert.equal(quoteOptionAction(asked, false, 'REVISE').why, 'They asked for changes');
  assert.equal(quoteOptionAction(at('REJECTED')).label, NEW_QUOTE);
  // Choosing an action keeps the request, with that action to take; one it does not allow is refused.
  const chosen = chooseAction(open, 'REVISE');
  assert.deepEqual([chosen.action, chosen.requestId, chosen.quotation.id], ['REVISE', 'req-1', QUOTE]);
  assert.equal(chooseAction(open, 'CREATE'), null);
  // A new quote, in the way picked, opens the revise form for this quote with the chat to go back to; sharing posts its card again.
  assert.deepEqual(quoteStep(chosen, CHAT, { mode: 'pdf' }), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT, mode: 'pdf' } });
  assert.deepEqual(quoteStep(chooseAction(open, 'SHARE'), CHAT), { kind: 'share', quotationId: QUOTE });
  // A request's line in the list says what it allows.
  assert.deepEqual(quoteOptionLine(open), { icon: 'refresh', sub: 'Share your quote again or send a new quote' });
  assert.deepEqual(quoteOptionLine(asked), { icon: 'edit', sub: 'Send a new quote or share your quote again · They asked for changes' });
  assert.deepEqual(quoteOptionLine(at('REJECTED')), { icon: 'edit', sub: 'Send a new quote · They declined it' });
  assert.deepEqual(quoteOptionLine(option('CREATE')), { icon: 'plus', sub: 'Write a quote' });
  assert.equal(quoteOptionLine(option('NONE')), null);
});

test('a card’s “Send a new quote” finds its request again and opens the sheet at how to write it; none when Keystone no longer takes one', () => {
  const result = { canQuote: true, options: [
    { ...option('CREATE'), requestId: 'req-0', actions: ['CREATE'] },
    { ...option('SHARE'), actions: ['SHARE', 'REVISE'] },
  ] };
  const choice = reviseChoice(result, QUOTE);
  assert.deepEqual([choice.requestId, choice.action, choice.actions, choice.quotation.id], ['req-1', 'REVISE', ['REVISE'], QUOTE]);
  // Straight to how: the one request, its one action a new quote.
  assert.equal(sheetStart([choice]), choice);
  assert.equal(requestStep(choice), 'ways');
  // Approved or another vendor chosen (no actions), the request closed, another quote, or an older server that takes none after a decline.
  assert.equal(reviseChoice({ canQuote: false, options: [{ ...option('NONE'), actions: [] }] }, QUOTE), null);
  assert.equal(reviseChoice({ canQuote: true, options: [option('SHARE')] }, QUOTE), null);
  assert.equal(reviseChoice(result, OTHER), null);
  assert.equal(reviseChoice(null, QUOTE), null);
  assert.equal(reviseChoice(result, ''), null);
  assert.equal(NO_NEW_QUOTE, 'You can’t send a new quote on this request now.');
});

test('the quote screen and form: a new quote can follow a declined, withdrawn or expired one, and one replacing an open quote goes in one go', () => {
  // Replacing an open quote (sent or viewed): no draft, so the customer is never left looking at "being updated".
  assert.equal(replacesOpenQuote('SENT'), true);
  assert.equal(replacesOpenQuote('VIEWED'), true);
  for (const status of ['DRAFT', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'SELECTED', 'SUPERSEDED', undefined]) assert.equal(replacesOpenQuote(status), false, String(status));
  assert.equal(REPLACES_NOTE, 'Your new quote replaces the one they have.');
  assert.deepEqual(quoteAgain('VIEWED', true), { offer: true, replaces: true, title: '', line: REPLACES_NOTE });
  // Declined need not be final, nor withdrawn or expired: offered while Keystone says a new quote can be sent (the quote's revisable).
  assert.deepEqual(quoteAgain('REJECTED', true), { offer: true, replaces: false, title: 'The customer declined your quote', line: 'You can still send them a new quote.' });
  assert.equal(quoteAgain('WITHDRAWN', true).title, 'You withdrew your quote');
  assert.equal(quoteAgain('EXPIRED', true).title, 'Your quote expired');
  // Never from the status alone: revisable false (another vendor's quote approved, a closed request) or missing (an older server) offers
  // nothing, and drops the line; the title still says what happened.
  for (const revisable of [false, undefined, null]) {
    assert.deepEqual(quoteAgain('REJECTED', revisable), { offer: false, replaces: false, title: 'The customer declined your quote', line: '' }, String(revisable));
    assert.deepEqual(quoteAgain('SENT', revisable), { offer: false, replaces: true, title: '', line: '' }, `SENT, ${revisable}`);
  }
  assert.equal(quoteAgain('EXPIRED').offer, false);
  // Never once approved or another vendor's quote was chosen; a draft is edited instead.
  for (const status of ['SELECTED', 'SUPERSEDED', 'DRAFT', 'toString', null]) assert.equal(quoteAgain(status, true), null, String(status));
  // The lead's quote a new one would follow: the newest declined, withdrawn or expired one, when none is a draft, open or approved.
  const q = (id, status, version) => ({ id, status, version });
  assert.equal(endedQuote([q('a', 'REJECTED', 2), q('b', 'EXPIRED', 1)]).id, 'a');
  assert.equal(endedQuote([q('b', 'EXPIRED', 1), q('a', 'WITHDRAWN', 3)]).id, 'a');
  assert.equal(endedQuote([q('s', 'SUPERSEDED', 4), q('a', 'REJECTED', 2)]).id, 'a');
  for (const status of ['DRAFT', 'SENT', 'VIEWED', 'SELECTED', 'SOMETHING_NEW']) assert.equal(endedQuote([q('a', 'REJECTED', 2), q('x', status, 1)]), null, status);
  assert.equal(endedQuote([q('s', 'SUPERSEDED', 1)]), null);
  assert.equal(endedQuote([]), null);
  assert.equal(endedQuote(null), null);
});

test('a PDF picked with Document can go as the quote: a new quote, the draft (edited in the form) or a new version, all in PDF mode with that file', () => {
  const result = { canQuote: true, options: [option('CREATE'), option('SEND'), option('REVISE'), option('SHARE'), option('NONE')] };
  // A request whose only step is sharing its open quote again (an older server) takes no PDF.
  assert.deepEqual(fileQuoteChoices(result).map(o => o.action), ['CREATE', 'SEND', 'REVISE']);
  assert.deepEqual(fileQuoteChoices({ canQuote: true, options: [option('SHARE')] }), []);
  assert.deepEqual(fileQuoteChoices(null), []);
  // Keystone now also offers a new quote on an open one: the PDF goes in the version that replaces it.
  const open = { ...option('SHARE'), actions: ['SHARE', 'REVISE'] };
  const [replacing] = fileQuoteChoices({ canQuote: true, options: [open] });
  assert.equal(replacing.action, 'REVISE');
  assert.deepEqual(quoteOptionAction(replacing, true), { label: 'Send a new quote with this PDF', icon: 'edit', why: 'Replaces the one they have' });
  assert.deepEqual(quoteStep(replacing, CHAT, { file: 'pdf-key' }), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT, mode: 'pdf', file: 'pdf-key' } });
  // After a decline, too.
  const declined = { ...option('REVISE', { id: QUOTE, status: 'REJECTED', version: 2 }), actions: ['REVISE'] };
  assert.equal(quoteOptionLine(fileQuoteChoices({ canQuote: true, options: [declined] })[0], true).sub, 'Send a new quote with this PDF · They declined it');
  const file = { file: 'pdf-key' };
  assert.deepEqual(quoteStep(option('CREATE'), CHAT, file), { kind: 'form', params: { inquiryId: 'req-1', conversationId: CHAT, mode: 'pdf', file: 'pdf-key' } });
  assert.deepEqual(quoteStep(option('CREATE'), CHAT, { mode: 'items', file: 'pdf-key' }).params.mode, 'pdf', 'the picked PDF is the quote');
  // The draft is edited in the form with the PDF (so it is checked again before it is sent), not posted from its screen.
  assert.deepEqual(quoteStep(option('SEND'), CHAT, file), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT, mode: 'pdf', file: 'pdf-key' } });
  assert.deepEqual(quoteStep(option('REVISE'), CHAT, file), { kind: 'form', params: { inquiryId: 'req-1', revisionOf: QUOTE, conversationId: CHAT, mode: 'pdf', file: 'pdf-key' } });
  assert.equal(quoteStep(option('SHARE'), CHAT, file), null);
  // The sheet says what the PDF does with each request.
  assert.equal(quoteOptionAction(option('CREATE'), true).label, 'Quote with this PDF');
  assert.equal(quoteOptionAction(option('SEND'), true).label, 'Use this PDF in your draft');
  assert.deepEqual(quoteOptionAction(option('REVISE'), true), { label: 'Send a new quote with this PDF', icon: 'edit', why: 'They asked for changes' });
  assert.equal(quoteOptionAction(option('SHARE'), true), null);
});

test('the picked PDF reaches the form by a key held in memory, never by its path: only a PDF the chat could send is held', () => {
  const pdf = { uri: 'file:///cache/DocumentPicker/a.pdf', name: ' Quote.pdf ', size: 2048, mimeType: 'application/pdf', kind: 'DOCUMENT' };
  const key = holdQuoteFile(pdf);
  assert.match(key, /^pdf-/);
  assert.deepEqual(heldQuoteFile(key), { uri: pdf.uri, name: 'Quote.pdf', size: 2048, mimeType: 'application/pdf' });
  assert.deepEqual(heldQuoteFile(key), heldQuoteFile(key), 'reading it does not let it go (the form may be drawn again)');
  releaseQuoteFile(key);
  assert.equal(heldQuoteFile(key), null);
  // Not a PDF, too big, or without a file: nothing is held. A key nobody handed out finds nothing.
  assert.equal(holdQuoteFile({ ...pdf, mimeType: 'image/png', name: 'a.png' }), null);
  assert.equal(holdQuoteFile({ ...pdf, size: 11 * 1024 * 1024 }), null);
  assert.equal(holdQuoteFile({ ...pdf, uri: '' }), null);
  assert.equal(holdQuoteFile(null), null);
  assert.equal(heldQuoteFile('file:///etc/passwd'), null);
  assert.equal(heldQuoteFile(undefined), null);
  // Only the newest few are kept.
  const keys = [1, 2, 3, 4, 5].map(n => holdQuoteFile({ ...pdf, name: `q${n}.pdf` }));
  assert.equal(heldQuoteFile(keys[0]), null);
  assert.equal(heldQuoteFile(keys[4]).name, 'q5.pdf');
  assert.equal(new Set(keys).size, 5);
});

test('sharing a quote: a card that came in live while the request was out is new; only one already on screen, or further up, is “already in this chat”', () => {
  const before = new Set(['m1', 'm2']);
  // The socket delivered the new card before Keystone answered: it is in the newest page, but was not on screen before asking.
  assert.equal(alreadyInChat(before, 'card-new', new Set(['card-new', 'm2', 'm1'])), false);
  assert.equal(alreadyInChat(before, 'card-new', null), false, 'the newest page could not be read: only what was on screen counts');
  // On screen before asking, or not among the newest messages (so further up the chat).
  assert.equal(alreadyInChat(new Set(['card-old', 'm1']), 'card-old', new Set(['card-old', 'm1'])), true);
  assert.equal(alreadyInChat(before, 'card-far-up', new Set(['m1', 'm2'])), true);
  assert.equal(alreadyInChat(before, '', new Set()), false);
  assert.equal(QUOTE_ALREADY_SHARED, 'Your quote is already in this chat.');
});

test('a draft whose date has passed is not sent; Keystone’s refusal says what to do instead of “This item changed”', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  assert.equal(draftLapsed({ status: 'DRAFT', validUntil: '2026-12-30T23:59:59.000Z' }, now), true);
  assert.equal(draftLapsed({ status: 'DRAFT', validUntil: '2027-01-30T23:59:59.000Z' }, now), false);
  assert.equal(draftLapsed({ status: 'SENT', validUntil: '2026-12-30T23:59:59.000Z' }, now), false, 'only a draft: a sent quote expires on its own');
  assert.equal(draftLapsed({ status: 'DRAFT', validUntil: null }, now), false);
  assert.equal(quoteSendProblem({ status: 409, message: 'Expired quotation cannot be sent' }), DRAFT_LAPSED);
  assert.equal(quoteSendProblem({ status: 409, message: 'Cannot send quotation in status SENT' }), null);
  assert.equal(quoteSendProblem({ status: 400, message: 'Expired' }), null);
  assert.equal(quoteSendProblem(null), null);
});

test('after a failed send, the quote and the chat are read again: a lost answer is never taken for a missing card, nor an unread quote for a draft', () => {
  // Only the answer was lost: the quote went out and its card is in the chat. Nothing to say: back to the chat, as when it works.
  assert.equal(chatSendOutcome({ sent: true, chat: true, carded: true, lost: true }), 'IN_CHAT');
  assert.equal(sendFailure({ sent: true, chat: true, carded: true, lost: true, reason: 'Offline', pdf: false }), null);
  // Lost, and the card not seen (the chat could not be read, or it is not there yet): sent, look in the chat, share again if missing.
  for (const carded of [false, null]) {
    assert.equal(chatSendOutcome({ sent: true, chat: true, carded, lost: true }), 'SENT_CHECK');
    assert.deepEqual(sendFailure({ sent: true, chat: true, carded, lost: true, reason: 'Offline', pdf: false }), {
      title: 'Your quote was sent', body: QUOTE_SENT_CHECK, button: 'Back to chat', to: 'chat',
    });
  }
  // Keystone answered and refused the card (a blocked chat): the card is missing.
  assert.equal(chatSendOutcome({ sent: true, chat: true, carded: false, lost: false }), 'CARD_MISSING');
  assert.equal(chatSendOutcome({ sent: true, chat: true, carded: null, lost: false }), 'CARD_MISSING');
  // The quote itself could not be read: nobody can tell yet. Not "saved as a draft".
  assert.equal(chatSendOutcome({ sent: null, chat: true, carded: null, lost: true }), 'UNKNOWN');
  assert.deepEqual(sendFailure({ sent: null, chat: true, lost: true, reason: 'You’re offline.', pdf: true }), {
    title: 'We couldn’t confirm your quote', body: `You’re offline.\n\n${QUOTE_UNCONFIRMED} Open the quote to check.`, button: 'Open quote', to: 'quote',
  });
  assert.equal(chatSendOutcome({ sent: false, chat: true, carded: true, lost: true }), 'DRAFT');
  assert.equal(chatSendOutcome({ sent: true, chat: false, carded: null, lost: true }), 'SENT');
  // Which failures are a lost answer rather than a refusal.
  assert.equal(answerLost({ status: 0 }), true);
  assert.equal(answerLost({ status: 504 }), true);
  assert.equal(answerLost({}), true);
  assert.equal(answerLost({ status: 403 }), false);
  assert.equal(answerLost({ status: 409 }), false);
  // The card looked for is the one for the version just sent, still showing.
  const page = [card('c3', 3, 3, summary({ version: 3 })), card('c2', 2, 2, summary())];
  assert.equal(hasQuoteCard(page, QUOTE, 3), true);
  assert.equal(hasQuoteCard(page, QUOTE, 4), false);
  assert.equal(hasQuoteCard(page, OTHER, 3), false);
  assert.equal(hasQuoteCard([{ ...page[0], withdrawnAt: '2026-12-25T00:00:00Z' }], QUOTE, 3), false);
  assert.equal(hasQuoteCard(page, QUOTE), true);
  assert.equal(hasQuoteCard(null, QUOTE, 3), false);
});

test('when the quote form’s chat step fails, it says whether the customer already has the quote', () => {
  // Keystone sent it before the card could be posted (a blocked chat): it says so, and goes back to the chat.
  assert.deepEqual(sendFailure({ sent: true, chat: true, reason: 'You blocked this customer.', pdf: false }), {
    title: 'Your quote was sent', body: 'You blocked this customer.\n\nThe customer has it, but it couldn’t be added to your chat.', button: 'Back to chat', to: 'chat',
  });
  assert.equal(sendFailure({ sent: true, chat: false, reason: 'Offline', pdf: false }).title, 'Your quote was sent');
  // Still a draft: open it to add the PDF again and send it.
  assert.deepEqual(sendFailure({ sent: false, chat: true, reason: 'Upload failed', pdf: true }), {
    title: 'Your quote is saved as a draft', body: 'Upload failed\n\nOpen the quote to add the PDF again and send it.', button: 'Open quote', to: 'quote',
  });
  assert.equal(sendFailure({ sent: false, chat: false, reason: '', pdf: false }).body, 'Open the quote to send it.');
  // Replacing an open quote (sent in one go) and left a draft: not just "saved". Until it is sent the customer sees their quote being
  // updated and can't approve it, so it says so and opens the draft to send it.
  assert.deepEqual(sendFailure({ sent: false, chat: true, reason: 'Upload failed', pdf: true, replacing: true }), {
    title: 'Your new quote isn’t sent yet',
    body: 'Upload failed\n\nUntil you send it, the customer sees their quote being updated and can’t approve it. Open the draft to add the PDF again and send it.',
    button: 'Open the draft', to: 'quote',
  });
  assert.equal(sendFailure({ sent: false, chat: false, reason: '', pdf: false, replacing: true }).body,
    'Until you send it, the customer sees their quote being updated and can’t approve it. Open the draft to send it.');
  // Only a draft reads so: once sent, or unknown, it says the same as for any quote.
  assert.equal(sendFailure({ sent: true, chat: true, reason: 'Blocked.', pdf: false, replacing: true }).title, 'Your quote was sent');
  assert.equal(sendFailure({ sent: null, chat: true, lost: true, reason: '', pdf: false, replacing: true }).title, 'We couldn’t confirm your quote');
});

test('a failure before the send step (the PDF upload, say) is a draft: nothing is read again, and it says to add the PDF again', () => {
  // The send step never started: a draft, whatever the quote read (or not read) would say.
  for (const quote of [null, undefined, { status: 'DRAFT' }, { status: 'SENT' }]) assert.equal(sentAfterFailure(false, quote), false);
  assert.deepEqual(sendFailure({ sent: sentAfterFailure(false, null), chat: true, lost: true, reason: 'You’re offline.', pdf: true }), {
    title: 'Your quote is saved as a draft', body: 'You’re offline.\n\nOpen the quote to add the PDF again and send it.', button: 'Open quote', to: 'quote',
  });
  assert.equal(sendFailure({ sent: sentAfterFailure(false, null), chat: false, lost: true, reason: 'You’re offline.', pdf: true }).title, 'Your quote is saved as a draft');
  // Once it started: from the quote read again, and unknown (not a draft) when it could not be read.
  assert.equal(sentAfterFailure(true, null), null);
  assert.equal(sentAfterFailure(true, { status: 'DRAFT' }), false);
  assert.equal(sentAfterFailure(true, { status: 'SENT' }), true);
  assert.equal(sendFailure({ sent: sentAfterFailure(true, null), chat: true, lost: true, reason: 'You’re offline.', pdf: true }).title, 'We couldn’t confirm your quote');
});

test('“Send as a quote” is offered at once from the requests the chat last read: only while Send quote shows and one can take the PDF', () => {
  const take = { canQuote: true, options: [option('CREATE', null)] };
  assert.equal(offersFileQuote(quoteControl(take), take), true);
  assert.equal(offersFileQuote('SEND', { canQuote: true, options: [option('SHARE'), option('REVISE')] }), true);
  // Send quote showing, but the only request can only share its open quote again (an older server): it takes no PDF.
  const shareOnly = { canQuote: true, options: [option('SHARE')] };
  assert.equal(quoteControl(shareOnly), 'SEND');
  assert.equal(offersFileQuote(quoteControl(shareOnly), shareOnly), false);
  // Keystone's actions say a new quote can replace it: the PDF can be that new quote.
  const replace = { canQuote: true, options: [{ ...option('SHARE'), actions: ['SHARE', 'REVISE'] }] };
  assert.equal(offersFileQuote(quoteControl(replace), replace), true);
  // No Send quote: "Ask them to send a request", nothing to do, or not known yet.
  const none = { canQuote: true, options: [option('NONE')] };
  assert.equal(offersFileQuote(quoteControl(none), none), false);
  assert.equal(offersFileQuote('ASK', { canQuote: false, options: [] }), false);
  assert.equal(offersFileQuote(null, null), false);
  assert.equal(offersFileQuote('ASK', take), false, 'the control on screen decides first');
  // Send quote showing from an earlier visit, before this screen's own read came back: offered; the read on tapping decides the request.
  assert.equal(offersFileQuote('SEND', null), true);
});

test('a burst of quote changes is read once, after the last of them; a call still waiting is dropped when the chat closes', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let reads = 0;
    const burst = debounce(() => { reads += 1; }, 400);
    burst.call(); mock.timers.tick(200); burst.call(); mock.timers.tick(200); burst.call();
    assert.equal(reads, 0);
    mock.timers.tick(400);
    assert.equal(reads, 1);
    burst.call(); burst.cancel(); mock.timers.tick(1000);
    assert.equal(reads, 1);
  } finally { mock.timers.reset(); }
});

test('the chat socket passes on conversation:quote for that chat only, and lets go of it with the socket', async () => {
  class FakeSocket {
    constructor() { this.connected = false; this.listeners = new Map(); this.auth = {}; }
    on(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(fn); return this; }
    off(name, fn) { this.listeners.get(name)?.delete(fn); return this; }
    fire(name, value) { this.listeners.get(name)?.forEach(fn => fn(value)); }
    connect() { this.connected = true; this.fire('connect'); return this; }
    disconnect() { if (this.connected) { this.connected = false; this.fire('disconnect'); } return this; }
    emit(event, payload, ack) { if (event === 'conversation:subscribe') ack?.({ ok: true }); return this; }
  }
  const sockets = [];
  const manager = new ConversationSocketManager(() => { const s = new FakeSocket(); sockets.push(s); return s; }, async () => 'token', async () => undefined);
  const seen = [];
  const stop = manager.watch('account-A', CHAT, { onQuote: event => seen.push(event) });
  await new Promise(resolve => setTimeout(resolve, 15));
  sockets[0].fire('conversation:quote', { conversationId: CHAT, quotationId: QUOTE });
  sockets[0].fire('conversation:quote', { conversationId: OTHER, quotationId: QUOTE });
  sockets[0].fire('conversation:quote', { conversationId: CHAT });
  assert.deepEqual(seen, [{ conversationId: CHAT, quotationId: QUOTE }]);
  stop();
  assert.equal(sockets[0].listeners.get('conversation:quote')?.size ?? 0, 0);
});

/** Loads a TypeScript service the way Metro would, with its imports replaced by the given stand-ins. */
async function load(path, modules) {
  const source = await read(path);
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, URL, AbortController, require: name => {
    if (name in modules) return modules[name];
    throw new Error(`Unexpected module ${name}`);
  } });
  return module.exports;
}

test('the quote endpoints: the chat’s quote options, the chat’s quotes, and sending a quote in the chat (an empty body, one card per version)', async () => {
  const calls = [];
  const quotes = { [QUOTE]: summary() };
  const answers = { options: { canQuote: true, options: [] }, quotes: { quotes }, post: { conversationId: CHAT, messageId: 'card-1' } };
  const api = {
    get: async (url, config) => { calls.push(['GET', url, config?.signal ?? null]); return { data: url.endsWith('/quotes') ? answers.quotes : answers.options }; },
    post: async (url, body) => { calls.push(['POST', url, body]); return { data: answers.post }; },
  };
  const { partnerMessaging } = await load('services/partner-messaging.ts', { './api': { api }, './chat-media.mjs': chatMedia, './provider-readiness.mjs': readiness });
  assert.equal((await partnerMessaging.quoteOptions(CHAT)).canQuote, true);
  assert.equal((await partnerMessaging.quotes(CHAT))[QUOTE].status, 'SENT');
  assert.equal((await partnerMessaging.sendQuote(QUOTE)).messageId, 'card-1');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['GET', `/conversations/${CHAT}/quote-options`, null], ['GET', `/conversations/${CHAT}/quotes`, null], ['POST', `/quotations/${QUOTE}/send-in-chat`, {}],
  ]);
  await assert.rejects(partnerMessaging.quoteOptions('nope'), /Invalid conversation reference/);
  await assert.rejects(partnerMessaging.quotes('nope'), /Invalid conversation reference/);
  await assert.rejects(partnerMessaging.sendQuote('nope'), /Invalid quote reference/);
  answers.options = { options: [] };
  await assert.rejects(partnerMessaging.quoteOptions(CHAT), /invalid quote options/);
  for (const bad of [{}, { quotes: [] }, { quotes: null }]) { answers.quotes = bad; await assert.rejects(partnerMessaging.quotes(CHAT), /invalid quotes/); }
  answers.post = { messageId: 'card-1' };
  await assert.rejects(partnerMessaging.sendQuote(QUOTE), /did not confirm the quote/);
});

test('the chat keeps its cards current: Keystone’s read of the chat’s quotes on open, reload, reconcile, share and each conversation:quote', async () => {
  const chat = await read('app/conversations/[id].tsx');
  const early = chat.indexOf('if(loading&&!conversation&&!summary)return');
  const before = text => { const i = chat.indexOf(text); assert.ok(i > 0 && i < early, `${text} sits above the early returns`); };
  // Hooks stay above the early returns.
  before('const quotes=useMemo(()=>currentQuotes(items,serverQuotes),[items,serverQuotes]);');
  before('const [quotePicks,setQuotePicks]=useState<{options:QuoteOption[];file:string|null}|null>(null);');
  before('const sentVersions=useMemo(()=>cardVersions(items),[items]);');
  before('useFocusEffect(useCallback(()=>{quoteSync.current.all()},[quoteable,id,user?.id,reload]));');
  assert.match(chat, /setServerQuotes\(old=>mergeQuotes\(old,fresh\)\)/);
  // The 25-second reconcile (also run on reconnecting and on coming back to the app) reads them and the customer's requests (a request
  // sent since posts nothing in the chat); a burst of conversation:quote signals is read once.
  assert.match(chat, /const reconcile=\(\)=>\{[\s\S]*?quoteSync\.current\.all\(\);\s*\};/);
  assert.match(chat, /onStatus:setLive,onReconcile:reconcile,/);
  assert.match(chat, /if\(state==='active'\)\{resumeConversations\(\);reconcile\(\)\}/);
  assert.match(chat, /setInterval\(\(\)=>\{if\(AppState\.currentState==='active'\)reconcile\(\)\},25000\)/);
  assert.match(chat, /onQuote:event=>\{if\(event\.conversationId===id&&accountRef\.current===owner\)quoteBurst\.call\(\)\}/);
  assert.match(chat, /quoteBurst\.cancel\(\);/);
  // A share reads them too, and judges “already here” by what was on screen before asking.
  assert.match(chat, /const before=new Set\(itemsRef\.current\.map\(m=>m\.id\)\);\s*try\{\s*const sent=await partnerMessaging\.sendQuote\(quotationId\);/);
  assert.match(chat, /quoteSync\.current\.all\(\);\s*if\(alreadyInChat\(before,sent\.messageId,newest\)\)setNotice\(QUOTE_ALREADY_SHARED\);/);
  // Cards and lines draw from the current summary.
  assert.match(chat, /const quoteCard=isQuoteCard\(row\)\?quoteRef\(row\):null;/);
  assert.match(chat, /<QuoteCard reference=\{quoteCard\} quote=\{cardQuote\(quoteCard,quotes\)\} versions=\{sentVersions\.get\(quoteCard\.id\)\}/);
  assert.match(chat, /onOpen=\{\(\)=>openQuote\(quoteCard\.id\)\} onRevise=\{\(\)=>void newQuote\(quoteCard\.id\)\}/);
  assert.match(chat, /pathname:'\/quotations\/\[quotationId\]',params:\{quotationId,conversationId:id\}/);
  // The card's Revise and "Send a new quote" do what "Send a new quote" does in the sheet: the requests read again, then the sheet at how
  // to write it (then the revise form, with this chat); a word when Keystone no longer takes one there.
  const again = chat.slice(chat.indexOf('const newQuote=async('), chat.indexOf('\n  };', chat.indexOf('const newQuote=async(')));
  assert.match(again, /if\(!id\|\|!owner\|\|quoteLock\.current\)return;/);
  assert.match(again, /const result=await partnerMessaging\.quoteOptions\(id\);[\s\S]*showOffer\(owner,result\);\s*const choice=reviseChoice\(result,quotationId\);/);
  assert.match(again, /if\(choice\)setQuotePicks\(\{options:\[choice\],file:null\}\);\s*else setNotice\(NO_NEW_QUOTE\);/);
  assert.doesNotMatch(chat, /reviseQuote/);
  assert.match(chat, /\{quoteNotice\(row,quotes\)\|\|'Conversation update'\}/);
  // The card sits in the partner's own bubble, as wide as a photo, with the time and ticks in its corner.
  assert.match(chat, /quoteBubble:\{width:QUOTE_CARD_WIDTH\+6,paddingHorizontal:3,paddingTop:3\}/);
});

test('Send quote sits beside the paperclip only while a request has something to do; with no request, a line to ask for one goes in the box', async () => {
  const chat = await read('app/conversations/[id].tsx');
  const pill = chat.slice(chat.indexOf('<View style={[styles.inputPill'), chat.indexOf('accessibilityLabel="Send message"'));
  assert.match(pill, /<Icon name="clip"[\s\S]*accessibilityLabel="Send quote"[\s\S]*<Icon name="receipt"[\s\S]*\{!draft\?<Pressable onPress=\{media\.openCamera\}/);
  assert.match(pill, /\{offer==='SEND'&&!draft\?<Pressable onPress=\{\(\)=>void openQuotes\(\)\} disabled=\{quoting\}/);
  // Only in a chat with a customer that this partner writes in as its vendor, never held back by contact sharing.
  const offered = chat.match(/const quoteable=([^;]*);/)?.[1] ?? '';
  assert.equal(offered, 'conversation?.id===id&&isQuoteChat(conversation,user?.id)');
  assert.doesNotMatch(offered, /contactSharing|locked/);
  assert.match(chat, /const offer=quoteable\?quoteOffer:null;/);
  assert.match(chat, /const control=quoteControl\(result\);/);
  // “Ask them to send a request” above the box: it fills the box (for the partner to send or change) and sends nothing.
  const composer = chat.slice(chat.indexOf(':canWrite?<View style={[styles.composer'), chat.indexOf('<View style={[styles.inputPill'));
  assert.match(composer, /\{offer==='ASK'&&!draft\?<Pressable onPress=\{\(\)=>void askForRequest\(\)\} disabled=\{quoting\} accessibilityRole="button" accessibilityLabel=\{ASK_FOR_REQUEST\}/);
  // It reads the requests again first: one sent since brings Send quote and a word; otherwise the line goes in the box (anything typed stays).
  const ask = chat.slice(chat.indexOf('const askForRequest=async()=>{'), chat.indexOf('\n  };', chat.indexOf('const askForRequest=async()=>{')));
  assert.match(ask, /const result=await partnerMessaging\.quoteOptions\(id\);[\s\S]*showOffer\(owner,result\);\s*control=quoteControl\(result\);/);
  assert.match(ask, /if\(askOutcome\(control\)==='NOTICE'\)\{setNotice\(REQUEST_ARRIVED\);return\}/);
  assert.match(ask, /setDraft\(current=>current\|\|ASK_FOR_REQUEST_LINE\);/);
  assert.match(ask, /inputRef\.current\?\.focus\(\);/);
  assert.doesNotMatch(ask, /partnerMessaging\.send\(|void send\(|sendQuote/);
  // A tap reads the requests again: none to act on says why; one with a quote goes straight to it; more (or one to write) open the sheet.
  assert.match(chat, /next=quotePick\(quoteChoices\(result\)\);\s*if\(next\.kind==='none'\)setNotice\(noQuoteNote\(result\)\);\s*else if\(next\.kind==='sheet'\)setQuotePicks\(\{options:next\.options,file:null\}\);/);
  assert.match(chat, /if\(next\.kind==='go'\)quoteFor\(next\.option\);/);
  // The control shows whenever a request has any action (Keystone's actions[], or its one action from an older server).
  assert.match(chat, /next=quotePick\(quoteChoices\(result\)\);/);
  assert.match(chat, /<QuoteOptionsSheet options=\{quotePicks\.options\} file=\{Boolean\(quotePicks\.file\)\} onClosed=\{\(\)=>setQuotePicks\(null\)\}\s*onPick=\{\(option,mode\)=>quoteFor\(option,\{mode,file:quotePicks\.file\}\)\}\/>/);
  // The form for CREATE and REVISE; a draft's own screen for SEND; the card straight away for SHARE.
  assert.match(chat, /const step=id\?quoteStep\(option,id,how\):null;/);
  assert.match(chat, /if\(step\.kind==='form'\)\{router\.push\(\{pathname:'\/quotations\/create',params:step\.params\} as never\);return\}/);
  assert.match(chat, /if\(step\.kind==='open'\)\{openQuote\(step\.quotationId\);return\}\s*void shareQuote\(step\.quotationId\);/);
  // One look-up or share at a time.
  assert.match(chat, /if\(!id\|\|!owner\|\|quoteLock\.current\)return;\s*quoteLock\.current=true;setQuoting\(true\)/);
  const sheet = await read('components/chat/QuoteOptionsSheet.tsx');
  assert.match(sheet, /<BottomSheet title="Send quote" closeLabel="Close Send quote"/);
  assert.match(sheet, /dismiss\(\(\) => onPick\(option\)\)/);
  assert.match(sheet, /quoteOptionTitle\(option\)/);
  assert.match(sheet, /const line = quoteOptionLine\(option, file\);/);
  // The sheet opens at the question for the only request (what to do with it, or how to write its quote), else with the requests; tapping
  // a request goes to its next step: ask which action, ask how, or hand it over.
  assert.match(sheet, /const start = sheetStart\(options, file\);\s*const step = start \? requestStep\(start\) : 'pick';/);
  assert.match(sheet, /onPress=\{\(\) => next\(option, requestStep\(option, file\), dismiss\)\}/);
  assert.match(sheet, /if \(step === 'pick'\) dismiss\(\(\) => onPick\(option\)\);\s*else setAt\(\{ option, step \}\);/);
  // Several actions: each a choice ("Send a new quote" with why, or "Share your quote again"); a new quote then asks how.
  assert.match(sheet, /actionChoices\(at\.option\)\.map\(choice => \([\s\S]*?onPress=\{\(\) => choose\(at\.option, choice\.action, dismiss\)\}/);
  assert.match(sheet, /const chosen = chooseAction\(option, action\);\s*if \(chosen\) next\(chosen, actionStep\(action\), dismiss\);/);
  assert.match(sheet, /QUOTE_WAYS\.map\(way => \([\s\S]*?dismiss\(\(\) => onPick\(at\.option, way\.mode\)\)/);
  // No new standalone button: every choice is a row of this one sheet.
  assert.doesNotMatch(sheet, /<Button/);
});

test('Document in the attach sheet offers “Send as a quote” beside sending the PDF as a file, where the customer has a request it can be the quote for', async () => {
  const [hook, chat] = await Promise.all([read('components/chat/useChatMedia.tsx'), read('app/conversations/[id].tsx')]);
  const documents = hook.slice(hook.indexOf('const fromDocuments = () =>'), hook.indexOf('\n  });', hook.indexOf('const fromDocuments = () =>')));
  // Asked only once the PDF passed the chat's own checks, and decided at once: the confirm step never waits on a read of the requests.
  assert.ok(documents.indexOf('documentProblem(file)') < documents.indexOf('quoteFile?.()'));
  assert.match(documents, /const asQuote = latest\.current\.quoteFile\?\.\(\) \?\? null;/);
  assert.doesNotMatch(documents, /await[^\n]*quoteFile/);
  assert.match(hook, /quoteFile\?: \(\) => \(\(file: PickedChatFile\) => void\) \| null;/);
  // The same confirm step: Cancel, then "Send as a quote" (only when offered), then sending it as a file.
  assert.match(documents, /\{ text: 'Cancel', style: 'cancel', onPress: \(\) => discardPickedFile\(file\.uri\) \},[\s\S]*\.\.\.\(asQuote \? \[\{ text: 'Send as a quote', onPress: \(\) => asQuote\(file\) \}\] : \[\]\),\s*\{ text: asQuote \? 'Send as a file' : 'Send', onPress: \(\) => enqueue\(\[file\], '', null\) \},/);
  // The chat offers it only where it sends quotes, from the requests it last read (kept with their chat and account), without a read.
  assert.match(chat, /quoteFile:\(\)=>fileQuote\.current\?\.\(\)\?\?null\}\)/);
  assert.match(chat, /quoteOffers\.set\(`\$\{id\}\|\$\{owner\}`,control\);setQuoteOffer\(control\);offerSeen\.current=\{key:`\$\{id\}\|\$\{owner\}`,result\};/);
  const offer = chat.slice(chat.indexOf('fileQuote.current=()=>{'), chat.indexOf('\n  };', chat.indexOf('fileQuote.current=()=>{')));
  assert.ok(offer.length > 0);
  // Not while another quote step is still going (then it is plain Send).
  assert.match(offer, /if\(!id\|\|!owner\|\|!quoteable\|\|quoteLock\.current\)return null;/);
  assert.match(offer, /if\(!offersFileQuote\(offer,offerSeen\.current\?\.key===key\?offerSeen\.current\.result:null\)\)return null;/);
  assert.doesNotMatch(offer, /quoteOptions|await/);
  // Only "Send as a quote" reads the requests again, to pick the one: one goes straight to its form, several to the sheet; none, a word why.
  const tapped = chat.slice(chat.indexOf('const quoteWithFile=async('), chat.indexOf('\n  };', chat.indexOf('const quoteWithFile=async(')));
  assert.match(tapped, /const result=await partnerMessaging\.quoteOptions\(id\);/);
  assert.match(tapped, /choices=fileQuoteChoices\(result\);\s*if\(!choices\.length\)setNotice\(noQuoteNote\(result\)\);/);
  assert.match(tapped, /holdQuoteFile\(file\)/);
  // A step still going is said, not a silent dead tap; a late answer opens the form only while this chat is still in front.
  assert.match(tapped, /if\(quoteLock\.current\)\{discardPickedFile\(file\.uri\);setNotice\('Your last quote step is still going\. Try again in a moment\.'\);return\}/);
  assert.match(tapped, /const held=choices\.length&&inFront\.current&&accountRef\.current===owner&&shownFor\.current===key\?holdQuoteFile\(file\):null;/);
  assert.match(tapped, /if\(!held\)\{discardPickedFile\(file\.uri\);return\}/);
  assert.match(tapped, /if\(choices\.length===1\)quoteFor\(choices\[0\],\{file:held\}\);\s*else setQuotePicks\(\{options:choices,file:held\}\);/);
});

test('the quote form and screen, opened from a chat, send in the chat and go back to it; without a chat they work as before', async () => {
  const create = await read('app/quotations/create.tsx');
  assert.match(create, /useLocalSearchParams<\{ inquiryId: string; revisionOf\?: string; conversationId\?: string; mode\?: string; file\?: string \}>\(\)/);
  assert.match(create, /const chatId = isUUID\(conversationId\) \? conversationId! : null;/);
  // From a chat only: the way chosen there, and the PDF picked there (by its key), which opens the form in PDF mode with that file.
  assert.match(create, /const chosenMode: QuoteMode \| null = chatId && \(askedMode === 'pdf' \|\| askedMode === 'items'\) \? askedMode : null;/);
  assert.match(create, /const \[handed\] = useState\(\(\) => \(chatId \? heldQuoteFile\(fileKey\) : null\)\);/);
  assert.match(create, /const opening: QuoteMode \| null = handed \? 'pdf' : chosenMode;/);
  assert.match(create, /useState<\(PickedProviderFile & \{ size\?: number \| null \}\) \| null>\(handed\)/);
  assert.match(create, /setMode\(opening \?\? \(fromPdf \? 'pdf' : 'items'\)\);/);
  // "Upload your quotation (PDF)": the picker opens once the form is on screen, once.
  assert.match(create, /const autoPick = useRef\(chosenMode === 'pdf' && !handed\);/);
  assert.match(create, /if \(loading \|\| !inquiry \|\| !autoPick\.current\) return;/);
  assert.match(create, /if \(!autoPick\.current\) return; autoPick\.current = false; void pickPdf\(\);/);
  assert.match(create, /if \(send && chatId\) \{ setStep\('sending'\); await partnerMessaging\.sendQuote\(quote\.id\); \}\s*else if \(send\) \{ setStep\('sending'\); await quotations\.send\(quote\.id\); \}/);
  assert.match(create, /if \(chatId\) router\.dismissTo\(`\/conversations\/\$\{encodeURIComponent\(chatId\)\}` as never\);\s*else router\.replace\(`\/quotations\/\$\{quote\.id\}` as never\);/);
  // A failure after saving reads the quote and the chat's newest messages again: an unread quote is unknown (not a draft), a lost answer
  // with the card in the chat is a success, and only a refusal says the card is missing.
  assert.match(create, /quotations\.get\(id\)\.catch\(\(\) => null\),\s*chatId \? partnerMessaging\.messages\(chatId\)\.then\(page => page\.messages\)\.catch\(\(\) => null\) : Promise\.resolve\(null\),/);
  assert.match(create, /sent: sentAfterFailure\(sendTried, now\), chat: !!chatId, carded: newest \? hasQuoteCard\(newest, id, now\?\.version \?\? savedVersion\) : null,/);
  // Only once the send step started: a failure before it (the PDF upload) is a draft, with nothing read again.
  assert.match(create, /let sendTried = false;/);
  assert.match(create, /await quoteDocuments\.upload\(quote\.id, pdf, setStep\);[\s\S]*sendTried = send;\s*if \(send && chatId\) \{ setStep\('sending'\); await partnerMessaging\.sendQuote/);
  assert.match(create, /const \[now, newest\] = sendTried \? await Promise\.all\(\[/);
  assert.match(create, /lost: answerLost\(normalizeApiError\(cause\)\),/);
  assert.match(create, /if \(!said\) \{ if \(chatId\) router\.dismissTo\(`\/conversations\/\$\{encodeURIComponent\(chatId\)\}` as never\); return; \}/);
  // A revision from a card may come with only the quote: its request is the quote's own.
  assert.match(create, /inquiryId \? inquiries\.get\(inquiryId, \{ signal: controller\.signal \}\)\s*: quoteLoad\.then\(quote => \{ if \(!quote\?\.inquiryId\) throw/);
  const detail = await read('app/quotations/[quotationId].tsx');
  assert.match(detail, /else if \(chatId\) \{ await partnerMessaging\.sendQuote\(quotationId\); router\.dismissTo\(`\/conversations\/\$\{encodeURIComponent\(chatId\)\}` as never\); return; \}\s*else await quotations\.send\(quotationId\);/);
  // Its checks stay in the way of sending: a PDF quote without its PDF, and a draft whose date has passed.
  assert.match(detail, /disabled=\{working \|\| missingPdf \|\| lapsed\}/);
  assert.match(detail, /const lapsed = draftLapsed\(data\);/);
  assert.match(detail, /const lapsedNow = quoteSendProblem\(problem\);/);
  // The same reading again after a failed send from a chat: done after all, back to the chat; a lost answer is not a missing card.
  assert.match(detail, /const outcome = chatSendOutcome\(\{ sent: now \? now\.status !== 'DRAFT' : null, chat: true, carded: now && newest \? hasQuoteCard\(newest, quotationId, now\.version\) : null, lost: answerLost\(problem\) \}\);/);
  assert.match(detail, /if \(said === null && chatId\) \{ router\.dismissTo\(`\/conversations\/\$\{encodeURIComponent\(chatId\)\}` as never\); return; \}/);
  // A closed request: said, and only Withdraw is left (and no new quote after a decline either).
  assert.match(detail, /const closedRequest = open_ && requestIsClosed\(inquiry\);/);
  // A new quote only from the quote's own revisable (false once the request closed, or another vendor's quote was approved).
  assert.match(detail, /const again = quoteAgain\(data\.status, data\.revisable\);/);
  assert.match(detail, /\) : undefined\) : closedRequest \? \(\s*<Button label="Withdraw quote"/);
  assert.match(detail, /\{closedRequest \? \(\s*<Banner tone="brand" icon="lock" title="Request closed">/);
  assert.match(detail, /revisionOf: data\.id, \.\.\.\(chatId \? \{ conversationId: chatId \} : \{\}\)/);
});

test('the partner reads Approved and Declined, with the customer’s reason on the quote screen too', async () => {
  const detail = await read('app/quotations/[quotationId].tsx');
  assert.match(detail, /title="Approved"/);
  assert.match(detail, /title=\{declinedLabel\(data\.closureReasonCode\)\}/);
  assert.doesNotMatch(detail, /title="Accepted"|can no longer accept/);
  // Another vendor's quote chosen: the same words as on the card.
  assert.match(detail, /data\.status === 'SUPERSEDED' \? \(\s*<Banner tone="brand" icon="info" title="Another quote chosen">The customer approved another vendor’s quote for this request\.<\/Banner>/);
  const card = await read('components/chat/QuoteCard.tsx');
  assert.match(card, /const status = cardStatus\(reference, quote, versions\);/);
  assert.match(card, /\{status\.revise \? \(/);
  assert.match(card, /<Pressable onPress=\{onOpen\} accessibilityRole="button" accessibilityLabel=\{said\} accessibilityHint="Opens the quote"/);
  // Its button (Revise, or "Send a new quote" after a decline) is its own beside the card's tap area, so a screen reader reaches both.
  assert.ok(card.indexOf('<Button label={status.reviseLabel}') > card.indexOf('</Pressable>'));
  // It re-reads the requests and opens the Send quote sheet at how to write the new quote: its hint says that, not "the quote form".
  assert.match(card, /<Button label=\{status\.reviseLabel\}[^>]*onPress=\{onRevise\} accessibilityHint="Choose how to write your new quote" \/>/);
  assert.doesNotMatch(card, /Opens the quote form for a new version/);
});
