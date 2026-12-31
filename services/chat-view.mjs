/**
 * How chats read, WhatsApp style: who a chat is with, the preview line, day separators and grouped bubbles. Kept free of React Native
 * so it can be unit tested.
 */
import { QUOTE_PREVIEW, isQuotePreview } from './quote-chat.mjs';

const KIND_TITLE = { EVENT_COORDINATION: 'Event team', CUSTOMER_SUPPORT: 'Keystone support', CUSTOMER_ADMIN: 'Keystone support', SHARED_EVENT: 'Shared event chat' };
/** Bubbles from the same person within this long read as one group (one tail, tight spacing). */
const GROUP_MS = 5 * 60 * 1000;

/** The people in a chat other than me, by name. */
export function otherNames(conversation, meId) {
  const people = Array.isArray(conversation?.participants) ? conversation.participants : [];
  return people.filter(p => p?.userId !== meId).map(p => (typeof p?.name === 'string' ? p.name.trim() : '')).filter(Boolean);
}

/** Who the chat is with, as its title: the other person (a booking chat), or the team it is with. */
export function chatTitle(conversation, meId) {
  const type = String(conversation?.type ?? '').toUpperCase();
  if (KIND_TITLE[type]) return KIND_TITLE[type];
  const names = otherNames(conversation, meId);
  if (names.length === 1) return names[0];
  if (names.length > 1) return `${names[0]} and ${names.length - 1} more`;
  return type === 'BOOKING_DIRECT' ? 'Booking chat' : type === 'DIRECT' ? 'Customer chat' : 'Keystone chat';
}

/** Up to two initials for an avatar ("Meera Iyer" → "MI"); empty when there is no name. */
export function initials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return (words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words.at(-1)[0]}`).toUpperCase();
}

/** A stable colour slot (0 to 5) for a person or chat, so the same chat always has the same avatar colour. */
export function hueIndex(key) {
  let hash = 0;
  for (const ch of String(key ?? '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % 6;
}

/**
 * Whether a chat belongs in the Messages list: someone has written in it. Tapping "Message" opens the chat on the server straight away, with
 * only Keystone's own welcome notice in it; that chat stays out of the list until the first real message (or an unread one) arrives.
 */
export function hasConversation(conversation) {
  return Boolean(conversation?.lastMessage) || (conversation?.unreadCount ?? 0) > 0;
}

/** What a last message without text says in the preview, by what it carries (Keystone's `lastMessage.media`). */
export const MEDIA_PREVIEW = Object.freeze({ IMAGE: '📷 Photo', VIDEO: '🎥 Video', DOCUMENT: '📄 Document', LOCATION: '📍 Location' });

/**
 * The preview line under a chat: "You: …" for my own last message; one line, trimmed. A photo, video, document or place sent without text
 * says so, and my quote card reads "Quote sent" (not its fixed text, which is written to the customer).
 */
export function previewText(conversation, meId) {
  const last = conversation?.lastMessage;
  const body = typeof last?.body === 'string' ? last.body.replace(/\s+/g, ' ').trim() : '';
  if (!last) return 'No messages yet';
  if (isQuotePreview(last, meId)) return QUOTE_PREVIEW;
  const shown = body || MEDIA_PREVIEW[last.media] || '';
  if (!shown) return 'Message unavailable';
  return last.senderId && last.senderId === meId ? `You: ${shown}` : shown;
}

const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** The day a separator shows: "Today", "Yesterday", a weekday within the week, or a date ("9 Jan 2026"). */
export function chatDay(iso, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return at.toLocaleDateString('en-IN', { weekday: 'long' });
  return at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The time on a bubble: "6:05 pm". */
export function bubbleTime(iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

const isSystem = m => String(m?.type ?? '').toUpperCase() === 'SYSTEM' || (!m?.senderId && m?.type !== 'TEXT');
const dayKey = iso => { const at = new Date(iso); return Number.isNaN(at.getTime()) ? '' : startOfDay(at); };

/**
 * The rows of a chat for a list drawn bottom-up (newest first), WhatsApp style: each message knows whether it starts a group (it
 * gets the tail and, in a group chat, the sender's name) and whether it ends one (more space below), and a day separator follows the
 * oldest message of each day.
 */
export function chatRows(messagesNewestFirst, now = new Date()) {
  const list = Array.isArray(messagesNewestFirst) ? messagesNewestFirst : [];
  const rows = [];
  const same = (a, b) => !!a && !!b && !isSystem(a) && !isSystem(b) && a.senderId === b.senderId && dayKey(a.createdAt) === dayKey(b.createdAt)
    && Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) <= GROUP_MS;
  list.forEach((message, index) => {
    const newer = list[index - 1], older = list[index + 1];
    rows.push({ kind: isSystem(message) ? 'system' : 'message', key: message.id, message, first: !same(message, older), last: !same(message, newer) });
    if (!older || dayKey(older.createdAt) !== dayKey(message.createdAt)) rows.push({ kind: 'day', key: `day-${message.id}`, label: chatDay(message.createdAt, now) });
  });
  return rows;
}

/** My message's delivery mark: waiting (clock), delivered (two ticks) or read (two blue ticks). */
export function deliveryMark(message, meId, otherReadSeq = 0) {
  if (!message || message.senderId !== meId) return null;
  if (message.deliveryStatus === 'PENDING') return 'pending';
  const readByOthers = Array.isArray(message.readBy) && message.readBy.some(r => (r?.userId ?? r) !== meId);
  if (readByOthers || (message.seq && otherReadSeq >= message.seq)) return 'read';
  return 'delivered';
}
