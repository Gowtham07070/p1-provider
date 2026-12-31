/**
 * Quotes in the chat with a customer: the partner's quote card and how it reads the customer's answer, the chat lines about a quote, and
 * the choices behind "Send quote". Kept free of React Native so it can be unit tested.
 */
import { isPdfQuote, planAdvancePaise } from './quote-form.mjs';
import { quoteValidity } from './quote-view.mjs';

/** The fixed text of a quote card's message (Keystone writes it, with no figures in it). */
export const QUOTE_CARD_BODY = 'Sent you a quote';

/** What a quote card says in the Messages list instead of its text. */
export const QUOTE_PREVIEW = 'Quote sent';

/** The Send quote control when the customer has sent this partner no request at all. */
export const ASK_FOR_REQUEST = 'Ask them to send a request';
/** What that control puts in the message box, for the partner to send or change (it is never sent by itself). */
export const ASK_FOR_REQUEST_LINE = 'Could you send me a request on Keystone? Then I can send you a quote here.';
/** Under the message box when Send quote finds nothing: no request at all, or none with anything left to do. */
export const NO_REQUEST_YET = 'They haven’t sent you a request yet.';
export const NOTHING_TO_QUOTE = 'Nothing to quote here right now.';
/** Sharing a quote whose card for this version is already in the chat (Keystone keeps one card per version). */
export const QUOTE_ALREADY_SHARED = 'Your quote is already in this chat.';
/** The quote went to the customer, but its card could not be posted in the chat (a blocked chat, say). */
export const QUOTE_NOT_IN_CHAT = 'Your quote was sent, but it couldn’t be added to the chat.';
/** A draft whose valid-until date has passed: Keystone refuses to send it until the date is moved. */
export const DRAFT_LAPSED = 'This draft’s valid-until date has passed. Edit the quote to choose a new date, then send it.';
/** "Ask them to send a request" tapped after the customer sent one: Send quote shows instead, and this says so. */
export const REQUEST_ARRIVED = 'They’ve sent you a request. Tap the receipt icon to send your quote.';
/** The quote went to the customer, but the answer was lost on the way, so whether its card is in the chat isn't known. */
export const QUOTE_SENT_CHECK = 'The customer has your quote, but the connection dropped before Keystone answered. If its card isn’t in your chat, share it again with Send quote.';
/** Neither the answer nor a fresh read of the quote came back: nobody can tell yet whether it went out. */
export const QUOTE_UNCONFIRMED = 'We couldn’t confirm whether your quote went out.';
/**
 * A new version of a quote, sent on its request: until the customer approves one, the partner may send a new quote at any time (while one
 * is open, it replaces it; after one was declined, withdrawn or expired, it follows it). The words for it everywhere in the app.
 */
export const NEW_QUOTE = 'Send a new quote';
/** A new quote written while the customer has an open one (sent or viewed): it is sent in one go, never left as a draft. */
export const REPLACES_NOTE = 'Your new quote replaces the one they have.';
/** A card's "Send a new quote" (or Revise) tapped when Keystone no longer takes one on that request (approved, another chosen, closed). */
export const NO_NEW_QUOTE = 'You can’t send a new quote on this request now.';

/**
 * Why the customer declined, as the partner reads it: the customer's own reasons (the same codes, said of them), or none. The customer
 * picks "Price is too high", "I booked another vendor", "My plans changed", "Not what I need" or "Other".
 */
export const DECLINE_REASONS = Object.freeze({
  PRICE: 'Price is too high',
  OTHER_VENDOR: 'They booked another vendor',
  PLANS_CHANGED: 'Their plans changed',
  NOT_A_FIT: 'Not what they need',
  OTHER: 'Other reason',
});

/** The reason code in words, or '' when there is none (or it is one this app does not know). */
export function declineReason(code) {
  return Object.prototype.hasOwnProperty.call(DECLINE_REASONS, String(code ?? '')) ? DECLINE_REASONS[code] : '';
}

/** "Declined · Price is too high", or "Declined" when no reason was picked. */
export function declinedLabel(code) {
  const reason = declineReason(code);
  return reason ? `Declined · ${reason}` : 'Declined';
}

/** The quotation a message carries (a quote card, or a chat line about a quote), or null. */
export function quoteRef(message) {
  const refs = Array.isArray(message?.references) ? message.references : [];
  const ref = refs.find(r => r?.type === 'QUOTATION' && typeof r.id === 'string' && r.id);
  return ref ?? null;
}

/**
 * A message taken back (deleted for everyone, or hidden by Keystone). It is never a card and its summary says nothing: the live event
 * carries only when it was withdrawn, so the row may still hold the references it had.
 */
export function isWithdrawn(message) {
  return Boolean(message?.withdrawnAt || message?.moderationHiddenAt || message?.deliveryStatus === 'WITHDRAWN');
}

/** A quote card: Keystone's card message, still showing. */
export function isQuoteCard(message) {
  return message?.card === 'QUOTE' && !isWithdrawn(message) && quoteRef(message) !== null;
}

/**
 * A chat where this partner (`meId`) sends quotes: a direct chat they write in as its vendor. Not one where the same account is the
 * customer (an account can be both), where Keystone has no request of theirs to quote.
 */
export function isQuoteChat(conversation, meId) {
  if (!conversation || conversation.type !== 'DIRECT' || conversation.access !== 'participant' || typeof meId !== 'string' || !meId) return false;
  const parties = Array.isArray(conversation.participants) ? conversation.participants : [];
  return parties.some(party => party?.userId === meId && party.role === 'PROVIDER');
}

/**
 * The versions each quotation has a card for in these messages (withdrawn ones left out), lowest first. Keystone posts one card per version
 * sent, in every chat that has the quote, so the highest is the version the customer was sent last, and the card after another names the
 * version that replaced it (a draft edited before sending skips numbers: those versions never reached the customer).
 */
export function cardVersions(messages) {
  const out = new Map();
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!isQuoteCard(message)) continue;
    const ref = quoteRef(message), version = Number(ref.version);
    if (!Number.isInteger(version) || version < 1) continue;
    const list = out.get(ref.id) ?? [];
    if (!list.includes(version)) list.push(version);
    out.set(ref.id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a - b);
  return out;
}

/** When Keystone read a summary (its `asOf`), in ms; a summary without one (an older server) is older than any with one. */
function readAt(quote) {
  const at = Date.parse(quote?.asOf ?? '');
  return Number.isFinite(at) ? at : -Infinity;
}

/** Whether `next` replaces `held`: it was read later; on a tie, the one that arrived last (`next`) is kept. */
export function isLaterSummary(next, held) {
  if (!next || typeof next !== 'object') return false;
  if (!held) return true;
  return readAt(next) >= readAt(held);
}

const isSummary = quote => Boolean(quote) && typeof quote === 'object' && typeof quote.status === 'string';
const entriesOf = quotes => quotes instanceof Map ? [...quotes] : quotes && typeof quotes === 'object' && !Array.isArray(quotes) ? Object.entries(quotes) : [];

/**
 * `held` with each of `incoming` (a Map, or Keystone's `{ [quotationId]: QuoteSummary }`) that was read later than what it holds for
 * that quotation. Answers may come back in any order: an older read never undoes a newer one. The same Map when nothing changed.
 */
export function mergeQuotes(held, incoming) {
  const base = held instanceof Map ? held : new Map();
  let next = null;
  for (const [id, quote] of entriesOf(incoming)) {
    if (typeof id !== 'string' || !id || !isSummary(quote)) continue;
    const current = (next ?? base).get(id);
    if (current === quote || !isLaterSummary(quote, current)) continue;
    next ??= new Map(base);
    next.set(id, quote);
  }
  return next ?? base;
}

const seqOf = m => Number(m?.seq) || 0;
const timeOf = m => Date.parse(m?.createdAt ?? '') || 0;
/** Older first: the lower number in the chat, or (for messages without one yet) the earlier time. */
const byArrival = (a, b) => seqOf(a) !== seqOf(b) ? seqOf(a) - seqOf(b) : timeOf(a) - timeOf(b);

/**
 * Each quotation's current summary, by its id: of every summary known (on the messages, in any order, and Keystone's own read of the
 * chat's quotes, `server`), the one read last. A withdrawn message says nothing. Among summaries without a time (an older server), the
 * newest message's wins, and the chat's own read comes last of all.
 */
export function currentQuotes(messages, server) {
  const list = (Array.isArray(messages) ? messages : []).filter(message => !isWithdrawn(message) && isSummary(quoteRef(message)?.quote)).sort(byArrival);
  const best = new Map();
  for (const message of list) {
    const ref = quoteRef(message);
    if (isLaterSummary(ref.quote, best.get(ref.id))) best.set(ref.id, ref.quote);
  }
  return mergeQuotes(best, server);
}

/** The summary a card shows: the current one for its quotation (see currentQuotes), unless the card's own was read later. */
export function cardQuote(ref, quotes) {
  if (!ref) return null;
  const own = isSummary(ref.quote) ? ref.quote : null;
  const held = quotes instanceof Map ? quotes.get(ref.id) ?? null : null;
  if (!held) return own;
  return own && readAt(own) > readAt(held) ? own : held;
}

const STATUS = {
  SENT: { label: 'Sent', tone: 'brand', icon: 'send' },
  VIEWED: { label: 'Viewed', tone: 'brand', icon: 'eye' },
  // Approving asks for the booking at once, or sends the customer to pick the day first: either way it lands in Bookings.
  APPROVED: { label: 'Approved', tone: 'ok', icon: 'check', detail: 'Their booking request will show in Bookings.' },
  CHANGES: { label: 'Changes asked', tone: 'warn', icon: 'edit', detail: 'Revise it to send a new version.' },
  EXPIRED: { label: 'Expired', tone: 'neutral', icon: 'clock' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral', icon: 'x', detail: 'You withdrew this quote.' },
  // SUPERSEDED: the customer approved another vendor's quote for the same request.
  OTHER_CHOSEN: { label: 'Another quote chosen', tone: 'neutral', icon: 'info', detail: 'The customer approved another vendor’s quote.' },
  UNAVAILABLE: { label: 'Unavailable', tone: 'neutral', icon: 'info', detail: 'This quote can’t be shown.' },
  // An open quote (or one being revised) whose request the customer closed or cancelled: it can no longer be approved or changed.
  REQUEST_CLOSED: { label: 'Request closed', tone: 'neutral', icon: 'lock', detail: 'The customer closed or cancelled the request.' },
};

/**
 * What the card says about the customer's answer: its status in words (with tone and icon), a line under it, the customer's own words
 * when they declined, and whether its button is offered (`revise`, with its words, `reviseLabel`): Revise once changes are asked, and "Send
 * a new quote" once the quote was declined, withdrawn or expired and the summary says one can be sent now (`revisable`). A card for an older
 * version says it was replaced, or (the newest card, while the partner writes the next version) that a draft is in progress, rather than
 * the answer to a version it does not show, and offers nothing. On a request the customer closed or cancelled there is nothing to do: an
 * open quote there reads "Request closed".
 *
 * `versions`: the versions this quotation has cards for in the chat (see cardVersions). With them, the newest card is the version last
 * sent, and an older card names the next card's version as the one that replaced it. Without them, the version just before the current
 * one is taken as the last sent.
 */
export function cardStatus(ref, quote, versions) {
  const base = { detail: '', note: '', revise: false, reviseLabel: '', current: true };
  if (!quote) return { ...base, key: 'UNAVAILABLE', ...STATUS.UNAVAILABLE, current: false };
  const shown = Number(ref?.version) || 0, latest = Number(quote.version) || 0;
  const older = shown > 0 && latest > shown;
  const known = Array.isArray(versions) && versions.includes(shown);
  // The card that came after this one in the chat, if any: the version sent next.
  const after = known ? versions.find(version => version > shown) ?? 0 : 0;
  const replaced = by => ({ ...base, key: 'REPLACED', label: 'Replaced', tone: 'neutral', icon: 'swap', current: false, detail: `Version ${by} replaced it.` });
  const closed = quote.requestOpen === false;
  if (quote.status === 'DRAFT' || quote.status === 'UPDATING') {
    // The version being written replaces only the one sent last (the newest card): a card older than that was replaced by a sent version.
    const by = known ? after : shown < latest - 1 ? latest - 1 : 0;
    if (older && by) return replaced(by);
    if (closed) return { ...base, key: 'REQUEST_CLOSED', ...STATUS.REQUEST_CLOSED, current: !older };
    return { ...base, key: 'DRAFT', label: 'Draft in progress', tone: 'warn', icon: 'edit', current: !older,
      detail: latest ? `Version ${latest} isn’t sent yet.` : 'Not sent yet.' };
  }
  if (older) return replaced(after || latest);
  // Declined, withdrawn or expired: a new quote can follow it, from the card's own button, only when Keystone says one can be sent now
  // (`revisable`; false once another vendor's quote was approved, as that closes this partner's invitation). Never from the status alone:
  // an older server leaves it out, and there declined is final.
  const again = !closed && quote.revisable === true ? { revise: true, reviseLabel: NEW_QUOTE } : {};
  switch (quote.status) {
    case 'SELECTED': return { ...base, key: 'APPROVED', ...STATUS.APPROVED };
    // In red: the customer turned the quote down.
    case 'REJECTED': return { ...base, key: 'DECLINED', label: declinedLabel(quote.closureReasonCode), tone: 'bad', icon: 'x',
      note: typeof quote.closureReason === 'string' ? quote.closureReason.trim() : '', ...again };
    case 'WITHDRAWN': return { ...base, key: 'WITHDRAWN', ...STATUS.WITHDRAWN, ...again };
    case 'EXPIRED': return { ...base, key: 'EXPIRED', ...STATUS.EXPIRED, ...again };
    case 'SUPERSEDED': return { ...base, key: 'OTHER_CHOSEN', ...STATUS.OTHER_CHOSEN };
    case 'SENT': case 'VIEWED':
      // Its figures still show (they are what the customer was sent), but changes asked on it can no longer be answered.
      if (closed) return { ...base, key: 'REQUEST_CLOSED', ...STATUS.REQUEST_CLOSED };
      if (quote.changeRequested) return { ...base, key: 'CHANGES', ...STATUS.CHANGES, revise: true, reviseLabel: 'Revise' };
      return { ...base, key: quote.status, ...STATUS[quote.status] };
    default: return { ...base, key: 'UNAVAILABLE', ...STATUS.UNAVAILABLE, current: false };
  }
}

/** A money string or number from Keystone ("70000.00") in paise, or 0 when it is not an amount. */
const paiseOf = value => { const n = Number(value); return value == null || value === '' || !Number.isFinite(n) ? 0 : Math.round(n * 100); };

/**
 * The figures a card shows, in rupees: the total, the advance and the balance (the quote's own plan, else Keystone's default of 30% when
 * booking), the first items as "Title × 2" with how many more, whether it is a PDF quote, and how long it stays valid. Null when the
 * card shows none (an older version, or a quote it cannot show).
 */
export function cardFigures(ref, quote, now = Date.now()) {
  if (!quote || !cardStatus(ref, quote).current) return null;
  const totalPaise = paiseOf(quote.totalAmount);
  if (!(totalPaise > 0)) return null;
  const own = Number(quote.advanceAmountPaise);
  const advancePaise = own > 0 && own <= totalPaise ? own : planAdvancePaise('30', totalPaise);
  const items = Array.isArray(quote.items) ? quote.items.filter(item => typeof item?.title === 'string' && item.title.trim()) : [];
  const pdf = isPdfQuote(quote);
  const lines = pdf ? [] : items.slice(0, 3).map(item => (Number(item.quantity) > 1 ? `${item.title.trim()} × ${item.quantity}` : item.title.trim()));
  const count = Math.max(Number(quote.itemCount) || 0, items.length);
  return {
    total: totalPaise / 100, advance: advancePaise / 100, balance: (totalPaise - advancePaise) / 100,
    items: lines, more: pdf ? 0 : Math.max(0, count - lines.length), pdf, validity: quoteValidity(quote, now),
  };
}

/**
 * A chat line about a quote, as it reads: "Quote declined: Price is too high" when the customer gave a reason, else Keystone's own words.
 * `quotes` (from currentQuotes) gives the current summary.
 */
export function quoteNotice(message, quotes) {
  const body = typeof message?.body === 'string' ? message.body : '';
  if (body.trim() !== 'Quote declined') return body;
  const quote = cardQuote(quoteRef(message), quotes);
  const reason = quote?.status === 'REJECTED' ? declineReason(quote.closureReasonCode) : '';
  return reason ? `Quote declined: ${reason}` : body;
}

/**
 * Whether a chat's last message (in the Messages list) is the partner's quote card: Keystone says so (`card`). Only an older server, which
 * leaves `card` out, is matched by the card's fixed text on the partner's own message.
 */
export function isQuotePreview(last, meId) {
  if (!last) return false;
  if (last.card !== undefined) return last.card === 'QUOTE';
  const body = typeof last.body === 'string' ? last.body.trim() : '';
  return body === QUOTE_CARD_BODY && Boolean(meId) && last.senderId === meId;
}

/**
 * What "Send quote" can do with each of the customer's requests. REVISE is a new version of the quote (Keystone's revise): it replaces an
 * open one, or follows one declined, withdrawn or expired.
 */
export const QUOTE_ACTIONS = Object.freeze({
  CREATE: { label: 'Write a quote', icon: 'plus' },
  SEND: { label: 'Send your draft', icon: 'send' },
  REVISE: { label: NEW_QUOTE, icon: 'edit' },
  SHARE: { label: 'Share your quote again', icon: 'refresh' },
});

/** The same requests when the partner picked a PDF in the chat and sends it as the quote: write one with it, put it in the draft, or a new version. */
export const FILE_QUOTE_ACTIONS = Object.freeze({
  CREATE: { label: 'Quote with this PDF', icon: 'doc' },
  SEND: { label: 'Use this PDF in your draft', icon: 'doc' },
  REVISE: { label: 'Send a new quote with this PDF', icon: 'edit' },
});

const KNOWN_ACTIONS = ['CREATE', 'SEND', 'REVISE', 'SHARE'];
/** What a PDF picked in the chat can be the quote for: not sharing an open quote again (that posts the version they have). */
const FILE_ACTIONS = ['CREATE', 'SEND', 'REVISE'];

/**
 * Every action a request allows, the main one first: Keystone's `actions` (an older server sends only `action`, so it is the one). Actions
 * this app does not know, and those that need the quote (send, revise, share) when there is none, are left out.
 */
export function quoteActions(option) {
  if (!option || typeof option !== 'object') return [];
  const listed = Array.isArray(option.actions) ? option.actions : [option.action];
  const quoted = typeof option.quotation?.id === 'string' && Boolean(option.quotation.id);
  const out = [];
  for (const action of listed) {
    if (!KNOWN_ACTIONS.includes(action) || out.includes(action)) continue;
    if (action !== 'CREATE' && !quoted) continue;
    out.push(action);
  }
  return out;
}

/** What a PDF picked in the chat does with a request: the first of its actions that takes one, or null. */
function fileAction(option) {
  return quoteActions(option).find(action => FILE_ACTIONS.includes(action)) ?? null;
}

/** The two ways to write a new quote, offered in the Send quote sheet: the partner's own quotation document, or the details typed in. */
export const QUOTE_WAYS = Object.freeze([
  Object.freeze({ mode: 'pdf', label: 'Upload your quotation (PDF)', detail: 'Your own quotation document, with its total', icon: 'upload' }),
  Object.freeze({ mode: 'items', label: 'Enter the details', detail: 'What you’ll provide and its price', icon: 'list' }),
]);

/**
 * The requests "Send quote" offers: those with something to do (a quote to write, a draft to send, a new quote to send, or one to share
 * again), each with every action it allows (`actions`, the main one first) and the main one as its `action`.
 */
export function quoteChoices(result) {
  const options = Array.isArray(result?.options) ? result.options : [];
  const out = [];
  for (const option of options) {
    if (!option || typeof option.requestId !== 'string' || !option.requestId) continue;
    const actions = quoteActions(option);
    if (actions.length) out.push({ ...option, action: actions[0], actions });
  }
  return out;
}

/**
 * The requests a PDF picked in the chat can be the quote for, each with what it does (`action`): a new quote, the draft, or a new version
 * of the quote (an open one too: the PDF goes in the version that replaces it). Not a request whose only step is sharing its open quote again.
 */
export function fileQuoteChoices(result) {
  const out = [];
  for (const option of quoteChoices(result)) {
    const action = fileAction(option);
    if (action) out.push({ ...option, action });
  }
  return out;
}

/**
 * Whether the "Send this document?" step offers "Send as a quote", decided at once (never waiting on Keystone) from what the chat last read
 * of the customer's requests: only while the Send quote control shows (`control`, see quoteControl), and, when that read (`result`) is at
 * hand, one of its requests can take a PDF as the quote (fileQuoteChoices). Tapping it reads the requests again, to pick the request.
 */
export function offersFileQuote(control, result) {
  if (control !== 'SEND') return false;
  return result == null || fileQuoteChoices(result).length > 0;
}

/** What choosing an action does next in the Send quote sheet: a quote to write (new, or a new version) asks how ('ways'); the rest is done ('pick'). */
export function actionStep(action) {
  return action === 'CREATE' || action === 'REVISE' ? 'ways' : 'pick';
}

/**
 * What tapping a request in the Send quote sheet does: 'actions', choose between the things it allows (send a new quote, or share the one
 * they have again); 'ways', choose how to write its quote (see actionStep); 'pick', its one step, at once. With a PDF picked in the chat
 * there is nothing to choose: that PDF is the quote (fileQuoteChoices says what it does).
 */
export function requestStep(option, file = false) {
  if (file) return 'pick';
  const actions = quoteActions(option);
  return actions.length > 1 ? 'actions' : actionStep(actions[0]);
}

/** The request with the action chosen for it in the sheet (one it allows) as its `action`, or null. */
export function chooseAction(option, action) {
  return quoteActions(option).includes(action) ? { ...option, action } : null;
}

/**
 * What Send quote does with the requests it found (quoteChoices): nothing to do; straight to the one request's only step (send its draft,
 * or share its quote again); or the sheet, to pick the request, what to do with it, or how to write its quote.
 */
export function quotePick(choices) {
  const list = Array.isArray(choices) ? choices : [];
  if (!list.length) return { kind: 'none' };
  if (list.length === 1 && requestStep(list[0]) === 'pick') return { kind: 'go', option: list[0] };
  return { kind: 'sheet', options: list };
}

/**
 * The request the Send quote sheet opens on, already picked: the only one, when tapping it would ask something next (what to do with it, or
 * how to write its quote: requestStep). Null when the sheet starts with the requests, and always when a PDF was picked (that PDF is the quote).
 */
export function sheetStart(options, file) {
  return !file && Array.isArray(options) && options.length === 1 && requestStep(options[0]) !== 'pick' ? options[0] : null;
}

/**
 * Why a new quote, as the sheet says under "Send a new quote": they declined it, you withdrew it, it expired; for an open quote, they asked
 * for changes (Keystone then puts the new quote first) or, when they did not, that it replaces the one they have.
 */
function newQuoteWhy(option) {
  switch (option?.quotation?.status) {
    case 'REJECTED': return 'They declined it';
    case 'WITHDRAWN': return 'You withdrew it';
    case 'EXPIRED': return 'It expired';
    default: return quoteActions(option)[0] === 'REVISE' ? 'They asked for changes' : 'Replaces the one they have';
  }
}

/** Under "Share your quote again" in the sheet. */
const SHARE_DETAIL = 'Posts the quote they have in this chat again';

/**
 * The choices for a request that allows several things (requestStep 'actions'), the main one first: "Send a new quote" with why under it,
 * and "Share your quote again".
 */
export function actionChoices(option) {
  return quoteActions(option).map(action => {
    const shown = quoteOptionAction(option, false, action);
    return { action, label: shown.label, icon: shown.icon, sub: action === 'SHARE' ? SHARE_DETAIL : shown.why };
  });
}

/**
 * A request's line in the sheet's list, under its title: what tapping it does, with why ("Send a new quote · They declined it"); for one
 * that allows several things, each of them ("Share your quote again or send a new quote"). `file`: what a PDF picked in the chat does with it.
 */
export function quoteOptionLine(option, file = false) {
  const actions = file ? [] : quoteActions(option);
  if (actions.length > 1) {
    const labels = actions.map((action, index) => { const label = QUOTE_ACTIONS[action].label; return index ? label.charAt(0).toLowerCase() + label.slice(1) : label; });
    const why = actions[0] === 'REVISE' ? newQuoteWhy(option) : '';
    return { icon: QUOTE_ACTIONS[actions[0]].icon, sub: [labels.join(' or '), why].filter(Boolean).join(' · ') };
  }
  const shown = quoteOptionAction(option, file);
  return shown ? { icon: shown.icon, sub: [shown.label, shown.why].filter(Boolean).join(' · ') } : null;
}

/**
 * The request a card's "Send a new quote" (or Revise) is for, from the requests read again: its quote, as a new version (REVISE only, so the
 * sheet opens at how to write it). Null when Keystone no longer takes one there (approved, another vendor chosen, the request closed).
 */
export function reviseChoice(result, quotationId) {
  if (typeof quotationId !== 'string' || !quotationId) return null;
  const option = quoteChoices(result).find(choice => choice.quotation?.id === quotationId && choice.actions.includes('REVISE'));
  return option ? { ...option, action: 'REVISE', actions: ['REVISE'] } : null;
}

/**
 * The control beside the message box, from the customer's requests (GET …/quote-options): 'SEND' (Send quote) when one has something
 * to do (a declined quote too: a new one can follow it); 'ASK' ("Ask them to send a request") when there is no request between them at
 * all; none when every request is done with (a quote approved, another vendor's chosen, or the request closed), and none while the answer
 * is unknown. Contact sharing plays no part.
 */
export function quoteControl(result) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.options)) return null;
  if (result.canQuote === true && quoteChoices(result).length) return 'SEND';
  return result.options.length ? null : 'ASK';
}

/** What Send quote says when it finds nothing to do. */
export function noQuoteNote(result) {
  return quoteControl(result) === 'ASK' ? NO_REQUEST_YET : NOTHING_TO_QUOTE;
}

const words = value => (typeof value === 'string' && value.trim() ? value.trim().charAt(0).toUpperCase() + value.trim().slice(1).toLowerCase().replaceAll('_', ' ') : '');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The event day as written ("Sat 24 Jan"), read as a calendar day so it never shifts across time zones. */
function eventDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? '' : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** A request in the "Send quote" sheet: "Wedding · Indiranagar, Bengaluru · Sat 24 Jan". */
export function quoteOptionTitle(option) {
  const area = [option?.locality, option?.city].filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()).join(', ');
  return [words(option?.eventType) || 'Event request', area, eventDay(option?.eventDate)].filter(Boolean).join(' · ');
}

/**
 * An action on a request as the sheet says it (by default its main one), with a word on why for a new quote. `file`: a PDF picked in the
 * chat goes with it (by default the request's `action`, as fileQuoteChoices set it).
 */
export function quoteOptionAction(option, file = false, action) {
  const which = action ?? (file ? (FILE_ACTIONS.includes(option?.action) ? option.action : fileAction(option)) : quoteActions(option)[0]);
  const shown = (file ? FILE_QUOTE_ACTIONS : QUOTE_ACTIONS)[which];
  if (!shown) return null;
  return { ...shown, why: which === 'REVISE' ? newQuoteWhy(option) : '' };
}

/**
 * The step a request's action takes, from the chat `conversationId`: the quote form (to write one, or revise one), with the chat to go
 * back to; a draft's own screen (`open`), which checks its PDF and its date before it is sent in the chat; or sharing an open quote's card
 * again (`share`). Null when there is nothing to do.
 *
 * `how.mode`: how a new quote, or a new version of one (REVISE: the revise form), is written ('pdf': the partner's own PDF, picked as the
 * form opens; 'items': the details typed in). Without it a new version starts in the quote's own way.
 * `how.file`: the key of a PDF picked in the chat (see quote-files.mjs): the form opens in PDF mode with it, for a new quote, a draft (edited
 * in the form, so it is checked again before sending) or a new version. Sharing the quote they have again takes no PDF.
 */
export function quoteStep(option, conversationId, how) {
  const quotationId = typeof option?.quotation?.id === 'string' ? option.quotation.id : '';
  const file = typeof how?.file === 'string' && how.file ? how.file : '';
  const mode = how?.mode === 'pdf' || how?.mode === 'items' ? how.mode : '';
  const withFile = file ? { mode: 'pdf', file } : {};
  switch (option?.action) {
    case 'CREATE': return option.requestId ? { kind: 'form', params: { inquiryId: option.requestId, conversationId, ...(file ? withFile : mode ? { mode } : {}) } } : null;
    case 'REVISE': return quotationId ? { kind: 'form', params: { inquiryId: option.requestId, revisionOf: quotationId, conversationId, ...(file ? withFile : mode ? { mode } : {}) } } : null;
    case 'SEND':
      if (!quotationId) return null;
      return file ? { kind: 'form', params: { inquiryId: option.requestId, revisionOf: quotationId, conversationId, ...withFile } } : { kind: 'open', quotationId };
    case 'SHARE': return quotationId && !file ? { kind: 'share', quotationId } : null;
    default: return null;
  }
}

/** What "Ask them to send a request" does once the requests are read again: the customer has sent one now ('NOTICE'), else fill the box. */
export function askOutcome(control) {
  return control === 'SEND' ? 'NOTICE' : 'FILL';
}

/**
 * After sharing a quote: was its card already in the chat? Yes when it was on screen before asking (`before`), or when the newest messages
 * (`newest`, null if they could not be read) do not hold it, so it sits further up. A card that came in live while the request was out is new.
 */
export function alreadyInChat(before, messageId, newest) {
  if (typeof messageId !== 'string' || !messageId) return false;
  return Boolean(before?.has?.(messageId)) || Boolean(newest && !newest.has(messageId));
}

/** A draft whose valid-until date has passed (Keystone will not send it). */
export function draftLapsed(quote, now = Date.now()) {
  if (quote?.status !== 'DRAFT') return false;
  const at = Date.parse(quote.validUntil ?? '');
  return Number.isFinite(at) && at <= now;
}

/** Keystone's refusal to send a quote, in words that say what to do: a lapsed date. Null for any other error. */
export function quoteSendProblem(error) {
  return error?.status === 409 && /expired/i.test(String(error?.message ?? '')) ? DRAFT_LAPSED : null;
}

/** Whether the chat's newest messages hold the card for this version of the quotation (any version when none is given). */
export function hasQuoteCard(messages, quotationId, version) {
  if (typeof quotationId !== 'string' || !quotationId || !Array.isArray(messages)) return false;
  const wanted = Number(version) || 0;
  return messages.some(message => isQuoteCard(message) && quoteRef(message).id === quotationId && (!wanted || Number(quoteRef(message).version) === wanted));
}

/**
 * Whether a failed request's answer was lost (no answer at all, a timeout, or a server fault) rather than Keystone refusing it: the step may
 * still have happened.
 */
export function answerLost(error) {
  const status = Number(error?.status) || 0;
  return status === 0 || status >= 500;
}

/**
 * Where a quote stands after the step that sends it failed, from what was read again: `sent` (true, false for a draft, null when the quote
 * could not be read), whether it was sent from a chat (`chat`), whether that chat's newest messages hold its card (`carded`, null when they
 * could not be read) and whether the answer was lost (`lost`) or Keystone refused. UNKNOWN: nothing says yet. DRAFT: not sent. SENT: sent,
 * outside a chat. IN_CHAT: it all went through (only the answer was lost). SENT_CHECK: sent, its card not seen, but the step may have posted
 * it. CARD_MISSING: sent, and Keystone refused the card (a blocked chat, say).
 */
export function chatSendOutcome({ sent, chat, carded, lost }) {
  if (sent === null || sent === undefined) return 'UNKNOWN';
  if (!sent) return 'DRAFT';
  if (!chat) return 'SENT';
  if (carded === true) return 'IN_CHAT';
  return lost ? 'SENT_CHECK' : 'CARD_MISSING';
}

/**
 * Whether the quote the form saved went out, once a later step failed (sendFailure's `sent`): not when the send step never started (the PDF
 * upload or attach failed first: it is a draft, and nothing needs reading again); otherwise from the quote read again (`quote`), and null
 * when it could not be read.
 */
export function sentAfterFailure(sendTried, quote) {
  if (!sendTried) return false;
  return quote ? quote.status !== 'DRAFT' : null;
}

/**
 * What the quote form says when it saved the quote but a later step failed (`reason`, already in words), from where the quote stands (see
 * chatSendOutcome). Null when nothing needs saying: it was sent and its card is in the chat, so the form goes back there as usual. `to` is
 * where the button goes: back to the chat, or to the quote.
 *
 * `replacing`: the new quote replaces one the customer has open (sent in one go, see replacesOpenQuote). Left a draft, it is not just
 * saved: until it is sent the customer sees their quote being updated and can't approve it, so it says so and opens the draft to send it.
 */
export function sendFailure({ sent, chat, carded = null, lost = false, reason, pdf, replacing = false }) {
  const why = typeof reason === 'string' && reason.trim() ? `${reason.trim()}\n\n` : '';
  const outcome = chatSendOutcome({ sent, chat, carded, lost });
  if (replacing && outcome === 'DRAFT') return { title: 'Your new quote isn’t sent yet',
    body: `${why}Until you send it, the customer sees their quote being updated and can’t approve it. Open the draft to ${pdf ? 'add the PDF again and ' : ''}send it.`,
    button: 'Open the draft', to: 'quote' };
  switch (outcome) {
    case 'IN_CHAT': return null;
    case 'UNKNOWN': return { title: 'We couldn’t confirm your quote', body: `${why}${QUOTE_UNCONFIRMED} Open the quote to check.`, button: 'Open quote', to: 'quote' };
    case 'SENT_CHECK': return { title: 'Your quote was sent', body: QUOTE_SENT_CHECK, button: 'Back to chat', to: 'chat' };
    case 'CARD_MISSING': return { title: 'Your quote was sent', body: `${why}The customer has it, but it couldn’t be added to your chat.`, button: 'Back to chat', to: 'chat' };
    case 'SENT': return { title: 'Your quote was sent', body: `${why}Open the quote to see where it stands.`, button: 'Open quote', to: 'quote' };
    default: return { title: 'Your quote is saved as a draft', body: `${why}Open the quote to ${pdf ? 'add the PDF again and ' : ''}send it.`, button: 'Open quote', to: 'quote' };
  }
}

/** A request the customer closed or cancelled (or that became a booking): its open quotes can no longer be approved, changed or revised. */
export function requestIsClosed(request) {
  return Boolean(request) && (request.status === 'CLOSED' || request.status === 'CONVERTED' || Boolean(request.withdrawnAt));
}

/**
 * Whether a new version of a quote in this state replaces one the customer has open (sent or viewed). While it is written the customer
 * sees their quote "being updated", so the form sends it in one go: no "Save as draft".
 */
export function replacesOpenQuote(status) {
  return status === 'SENT' || status === 'VIEWED';
}

/**
 * What a quote's own screen says about sending a new quote on its request (null: a quote that never takes one: approved, another vendor's
 * chosen, or a draft, which is edited instead). A new quote replaces an open one, or follows one declined, withdrawn or expired, but it is
 * offered (`offer`, with the line beside it) only when Keystone says it can be sent now: the quote's `revisable` (GET /quotations/:id),
 * never its status alone. False or missing (an older server) offers nothing: no button and no line. `title` names what happened, for a
 * screen that says it in a banner.
 */
export function quoteAgain(status, revisable) {
  const replaces = replacesOpenQuote(status);
  const title = Object.prototype.hasOwnProperty.call(ENDED, String(status ?? '')) ? ENDED[status] : '';
  if (!replaces && !title) return null;
  const offer = revisable === true;
  return { offer, replaces, title, line: offer ? (replaces ? REPLACES_NOTE : 'You can still send them a new quote.') : '' };
}
const ENDED = Object.freeze({ REJECTED: 'The customer declined your quote', WITHDRAWN: 'You withdrew your quote', EXPIRED: 'Your quote expired' });
/** A lead's quotes once none is a draft, open or approved: what is left was declined, withdrawn, expired or lost to another vendor. */
const FINISHED = ['REJECTED', 'WITHDRAWN', 'EXPIRED', 'SUPERSEDED'];

/**
 * The quote a lead's "Send a new quote" would follow: the newest declined, withdrawn or expired one, when none of the lead's quotes is a
 * draft, open or approved (those are the next step instead). Null otherwise. Whether a new quote can be sent is not this: it is that
 * quote's own `revisable`, read with it (quoteAgain).
 */
export function endedQuote(quotes) {
  const list = Array.isArray(quotes) ? quotes.filter(quote => quote && typeof quote === 'object') : [];
  if (list.some(quote => !FINISHED.includes(quote.status))) return null;
  const newest = [...list].sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  return newest.find(quote => Object.prototype.hasOwnProperty.call(ENDED, quote.status) && typeof quote.id === 'string' && Boolean(quote.id)) ?? null;
}

/** How long a burst of quote changes (conversation:quote) is gathered before the chat reads them once. */
export const QUOTE_BURST_MS = 400;

/**
 * `run` once, `wait` ms after the last of a burst of calls. `cancel` drops a call still waiting (when the chat closes).
 */
export function debounce(run, wait = QUOTE_BURST_MS) {
  let timer = null;
  return {
    call() { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; run(); }, wait); },
    cancel() { if (timer) clearTimeout(timer); timer = null; },
  };
}
