import type { ConversationParticipant, MessageReference, QuoteAction, QuoteDeclineReason, QuoteOption, QuoteOptions, QuoteSummary } from './partner-messaging';
import type { QuoteMode } from './quote-form.mjs';
import type { TagTone } from './tab-view.mjs';
import type { IconName } from '../ui/Icon';

type MessageLike = { id?: string; seq?: number | null; createdAt?: string; body?: string | null; card?: string | null; references?: readonly MessageReference[] | null; withdrawnAt?: string | null; moderationHiddenAt?: string | null; deliveryStatus?: string | null };
type Quotes = Map<string, QuoteSummary> | Readonly<Record<string, QuoteSummary>> | null | undefined;
export type CardStatusKey = 'SENT' | 'VIEWED' | 'APPROVED' | 'DECLINED' | 'CHANGES' | 'EXPIRED' | 'WITHDRAWN' | 'OTHER_CHOSEN' | 'REPLACED' | 'DRAFT' | 'REQUEST_CLOSED' | 'UNAVAILABLE';
export type CardStatus = {
  key: CardStatusKey; label: string; tone: TagTone; icon: IconName;
  /** A line under the status ('' for none). */
  detail: string;
  /** The customer's own words when they declined ('' for none). */
  note: string;
  /** Offer the card's button: Revise (changes were asked on the version it shows), or "Send a new quote" (declined, withdrawn or expired). */
  revise: boolean;
  /** The button's words ('' when there is none). */
  reviseLabel: string;
  /** The card shows the current version (so its figures are the quote's own). */
  current: boolean;
};
export type CardFigures = { total: number; advance: number; balance: number; items: string[]; more: number; pdf: boolean; validity: string };
/** How the form opens: `mode` 'pdf' (the partner's own PDF) or 'items'; `file`, the key of a PDF picked in the chat (quote-files.mjs). */
export type QuoteHow = { mode?: QuoteMode | null; file?: string | null };
export type QuoteStep =
  | { kind: 'form'; params: { inquiryId: string; revisionOf?: string; conversationId: string; mode?: QuoteMode; file?: string } }
  | { kind: 'open'; quotationId: string }
  | { kind: 'share'; quotationId: string };
/** The control beside the message box: Send quote, "Ask them to send a request", or none. */
export type QuoteControl = 'SEND' | 'ASK' | null;
export type SendFailure = { title: string; body: string; button: string; to: 'chat' | 'quote' };
export type ChatSendOutcome = 'UNKNOWN' | 'DRAFT' | 'SENT' | 'IN_CHAT' | 'SENT_CHECK' | 'CARD_MISSING';
export type QuotePick = { kind: 'none' } | { kind: 'go'; option: QuoteOption } | { kind: 'sheet'; options: QuoteOption[] };
export type QuoteWay = { mode: QuoteMode; label: string; detail: string; icon: IconName };
/** What tapping a request (or choosing an action) in the Send quote sheet does next. */
export type QuoteSheetStep = 'actions' | 'ways' | 'pick';
export type QuoteActionChoice = { action: Exclude<QuoteAction, 'NONE'>; label: string; icon: IconName; sub: string };
/** `offer`: Keystone says a new quote can be sent now (`revisable`); `line` is '' when it does not. */
export type QuoteAgain = { offer: boolean; replaces: boolean; title: string; line: string };

export declare const QUOTE_CARD_BODY: string;
export declare const QUOTE_PREVIEW: string;
export declare const ASK_FOR_REQUEST: string;
export declare const ASK_FOR_REQUEST_LINE: string;
export declare const NO_REQUEST_YET: string;
export declare const NOTHING_TO_QUOTE: string;
export declare const QUOTE_ALREADY_SHARED: string;
export declare const QUOTE_NOT_IN_CHAT: string;
export declare const DRAFT_LAPSED: string;
export declare const REQUEST_ARRIVED: string;
export declare const QUOTE_SENT_CHECK: string;
export declare const QUOTE_UNCONFIRMED: string;
export declare const NEW_QUOTE: string;
export declare const REPLACES_NOTE: string;
export declare const NO_NEW_QUOTE: string;
export declare const QUOTE_BURST_MS: number;
export declare const DECLINE_REASONS: Readonly<Record<QuoteDeclineReason, string>>;
export declare function declineReason(code: string | null | undefined): string;
export declare function declinedLabel(code: string | null | undefined): string;
export declare function quoteRef(message: MessageLike | null | undefined): MessageReference | null;
export declare function isWithdrawn(message: MessageLike | null | undefined): boolean;
export declare function isQuoteCard(message: MessageLike | null | undefined): boolean;
export declare function isQuoteChat(conversation: { type?: string | null; access?: string | null; participants?: readonly Partial<ConversationParticipant>[] | null } | null | undefined, meId: string | null | undefined): boolean;
export declare function cardVersions(messages: readonly MessageLike[] | null | undefined): Map<string, number[]>;
export declare function isLaterSummary(next: QuoteSummary | null | undefined, held: QuoteSummary | null | undefined): boolean;
export declare function mergeQuotes(held: Map<string, QuoteSummary> | null | undefined, incoming: Quotes): Map<string, QuoteSummary>;
export declare function currentQuotes(messages: readonly MessageLike[] | null | undefined, server?: Quotes): Map<string, QuoteSummary>;
export declare function cardQuote(ref: MessageReference | null | undefined, quotes?: Map<string, QuoteSummary>): QuoteSummary | null;
export declare function cardStatus(ref: Pick<MessageReference, 'version'> | null | undefined, quote: QuoteSummary | null | undefined, versions?: readonly number[] | null): CardStatus;
export declare function cardFigures(ref: Pick<MessageReference, 'version'> | null | undefined, quote: QuoteSummary | null | undefined, now?: number): CardFigures | null;
export declare function quoteNotice(message: MessageLike | null | undefined, quotes?: Map<string, QuoteSummary>): string;
export declare function isQuotePreview(last: { body?: string | null; senderId?: string | null; card?: string | null } | null | undefined, meId?: string | null): boolean;
export declare const QUOTE_ACTIONS: Readonly<Record<Exclude<QuoteAction, 'NONE'>, { label: string; icon: IconName }>>;
export declare const FILE_QUOTE_ACTIONS: Readonly<Record<'CREATE' | 'SEND' | 'REVISE', { label: string; icon: IconName }>>;
export declare const QUOTE_WAYS: readonly QuoteWay[];
export declare function quoteActions(option: Partial<QuoteOption> | null | undefined): Exclude<QuoteAction, 'NONE'>[];
export declare function quoteChoices(result: Pick<QuoteOptions, 'options'> | null | undefined): QuoteOption[];
export declare function fileQuoteChoices(result: Pick<QuoteOptions, 'options'> | null | undefined): QuoteOption[];
export declare function offersFileQuote(control: QuoteControl, result: Pick<QuoteOptions, 'options'> | null | undefined): boolean;
export declare function actionStep(action: QuoteAction | null | undefined): Exclude<QuoteSheetStep, 'actions'>;
export declare function requestStep(option: Partial<QuoteOption> | null | undefined, file?: boolean | string | null): QuoteSheetStep;
export declare function chooseAction(option: QuoteOption, action: QuoteAction): QuoteOption | null;
export declare function quotePick(choices: readonly QuoteOption[] | null | undefined): QuotePick;
export declare function sheetStart(options: readonly QuoteOption[] | null | undefined, file?: boolean | string | null): QuoteOption | null;
export declare function quoteControl(result: QuoteOptions | null | undefined): QuoteControl;
export declare function noQuoteNote(result: QuoteOptions | null | undefined): string;
export declare function quoteOptionTitle(option: Partial<QuoteOption> | null | undefined): string;
export declare function quoteOptionAction(option: Partial<QuoteOption> | null | undefined, file?: boolean, action?: QuoteAction): { label: string; icon: IconName; why: string } | null;
export declare function actionChoices(option: Partial<QuoteOption> | null | undefined): QuoteActionChoice[];
export declare function quoteOptionLine(option: Partial<QuoteOption> | null | undefined, file?: boolean): { icon: IconName; sub: string } | null;
export declare function reviseChoice(result: Pick<QuoteOptions, 'options'> | null | undefined, quotationId: string | null | undefined): QuoteOption | null;
export declare function quoteStep(option: QuoteOption | null | undefined, conversationId: string, how?: QuoteHow | null): QuoteStep | null;
export declare function askOutcome(control: QuoteControl): 'NOTICE' | 'FILL';
export declare function alreadyInChat(before: ReadonlySet<string> | null | undefined, messageId: string | null | undefined, newest: ReadonlySet<string> | null | undefined): boolean;
export declare function draftLapsed(quote: { status?: string | null; validUntil?: string | null } | null | undefined, now?: number): boolean;
export declare function quoteSendProblem(error: { status?: number; message?: string } | null | undefined): string | null;
export declare function hasQuoteCard(messages: readonly MessageLike[] | null | undefined, quotationId: string | null | undefined, version?: number | null): boolean;
export declare function answerLost(error: { status?: number | null } | null | undefined): boolean;
export declare function chatSendOutcome(input: { sent: boolean | null | undefined; chat: boolean; carded?: boolean | null; lost?: boolean }): ChatSendOutcome;
export declare function sentAfterFailure(sendTried: boolean, quote: { status?: string | null } | null | undefined): boolean | null;
export declare function sendFailure(input: { sent: boolean | null; chat: boolean; carded?: boolean | null; lost?: boolean; reason?: string | null; pdf: boolean; replacing?: boolean }): SendFailure | null;
export declare function requestIsClosed(request: { status?: string | null; withdrawnAt?: string | null } | null | undefined): boolean;
export declare function replacesOpenQuote(status: string | null | undefined): boolean;
export declare function quoteAgain(status: string | null | undefined, revisable?: boolean | null): QuoteAgain | null;
export declare function endedQuote<T extends { id: string; status: string; version?: number | null }>(quotes: readonly T[] | null | undefined): T | null;
export declare function debounce(run: () => void, wait?: number): { call(): void; cancel(): void };
