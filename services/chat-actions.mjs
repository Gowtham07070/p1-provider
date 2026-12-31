// The chat actions of the partner's Messages list (long press on a chat), as in WhatsApp: pin, archive, block and delete. Kept free of
// React Native so they can be unit tested.

/** Chats a partner can pin to the top of Messages (the server's limit). */
export const MAX_PINNED = 3;

/**
 * What can be done to a chat, in the order the sheet lists them. Keystone Support has its own place at the top of Messages and none of these
 * (as in the customer app). Only a chat with a customer (a booking chat, or one outside any booking) can be blocked; an archived chat is
 * unarchived before it can be pinned.
 */
export function chatActions(item, name = '') {
  if (!item?.id || item.type === 'CUSTOMER_SUPPORT') return [];
  const who = String(name || '').trim() || 'this customer';
  const actions = [];
  if (!item.archived) actions.push(item.pinned ? { key: 'unpin', label: 'Unpin chat', icon: 'tack' } : { key: 'pin', label: 'Pin chat', icon: 'tack' });
  actions.push(item.archived ? { key: 'unarchive', label: 'Unarchive chat', icon: 'archive' } : { key: 'archive', label: 'Archive chat', icon: 'archive' });
  if (['BOOKING_DIRECT', 'DIRECT'].includes(String(item.type ?? '').toUpperCase())) {
    actions.push(item.blocked === 'BY_ME' ? { key: 'unblock', label: `Unblock ${who}`, icon: 'block' } : { key: 'block', label: `Block ${who}`, icon: 'block', destructive: true });
  }
  actions.push({ key: 'delete', label: 'Delete chat', icon: 'trash', destructive: true });
  return actions;
}

/** The actions that are asked about first, with what the question says. */
export function chatActionConfirm(key, name = '') {
  const who = String(name || '').trim() || 'this customer';
  if (key === 'delete') return {
    title: 'Delete this chat?',
    message: `The chat with ${who} and its messages will be removed from your Messages. ${who} keeps their copy, and Keystone keeps a record in case of a dispute. If someone writes again, the chat comes back with the new messages only.`,
    confirm: 'Delete chat',
  };
  if (key === 'block') return {
    title: `Block ${who}?`,
    message: 'Neither of you will be able to send messages in your booking chats. The booking stays as it is, and the Keystone team will be told so they can help with it. You can unblock at any time.',
    confirm: 'Block',
  };
  return null;
}

/** The list after an action, before the server has answered (undone if it refuses). Archived and deleted chats leave the list they were in. */
export function applyChatAction(items, id, key, now = new Date()) {
  const rows = Array.isArray(items) ? items : [];
  if (key === 'archive' || key === 'unarchive' || key === 'delete') return rows.filter(row => row?.id !== id);
  return rows.map(row => {
    if (row?.id !== id) return row;
    if (key === 'pin') return { ...row, pinned: true, pinnedAt: now.toISOString() };
    // An unpinned chat takes its place by activity again: its pinned cursor (p…) becomes the activity one the server would give it.
    if (key === 'unpin') { const ms = Date.parse(row.updatedAt ?? ''); return { ...row, pinned: false, pinnedAt: null, cursor: String(row.cursor ?? '').startsWith('p') && ms ? `${ms}:${row.id}` : row.cursor }; }
    if (key === 'block') return { ...row, blocked: 'BY_ME' };
    if (key === 'unblock') return { ...row, blocked: null };
    return row;
  });
}

/**
 * A reload's rows, with the actions taken here since it set off: a reload that set off before an action still shows the chat as it was, so
 * the action is applied to its rows again. A reload that set off afterwards is the server's word. `changes` maps a chat's id to the action,
 * when the server confirmed it (`at`, ms; Infinity while it is still under way, so every reload keeps it) and when it was tapped (`when`).
 */
export function withLocalChanges(rows, changes, startedAt) {
  let out = Array.isArray(rows) ? rows : [];
  for (const [id, change] of changes ?? []) if (change?.at >= startedAt) {
    // Re-applied with the time of the tap, not of the reload, so re-applied pins keep the order they were made in.
    const tapped = new Date(change.when ?? change.at);
    out = applyChatAction(out, id, change.key, Number.isFinite(tapped.getTime()) ? tapped : undefined);
  }
  return out;
}

/**
 * The rows of a longer list (older pages already loaded) that come after a fresh first page, kept when only that page is read again: those
 * whose place in the list (their cursor: activity time, then id) is after the page's last row. None when the page is the whole list, so a
 * chat that left the list is not kept. Pinned rows are always on the first page.
 */
export function rowsAfterPage(prev, next, pageSize = 30) {
  const page = Array.isArray(next) ? next : [];
  const end = /^(\d+):(.+)$/.exec(String(page.at(-1)?.cursor ?? ''));
  if (page.length < pageSize || !end) return [];
  const ids = new Set(page.map(row => row?.id));
  const at = Number(end[1]), id = end[2];
  return (Array.isArray(prev) ? prev : []).filter(row => {
    // Server pins have pinned cursors (p…) and are always on the first page, so the cursor check below keeps them out; a chat pinned here
    // and not yet confirmed keeps its place (orderChats lifts it to the top).
    if (!row || ids.has(row.id)) return false;
    const place = /^(\d+):(.+)$/.exec(String(row.cursor ?? ''));
    return Boolean(place) && (Number(place[1]) < at || (Number(place[1]) === at && place[2] < id));
  });
}

/** Pinned chats first (most recently pinned on top, as the server lists them), then the newest activity first. */
export function orderChats(items) {
  const pinnedAt = row => (row?.pinned ? (Date.parse(row.pinnedAt ?? '') || 1) : 0);
  return [...(Array.isArray(items) ? items : [])].sort((a, b) => pinnedAt(b) - pinnedAt(a) || (Date.parse(b?.updatedAt ?? '') || 0) - (Date.parse(a?.updatedAt ?? '') || 0));
}

/** What to tell the partner when an action did not go through. */
export function chatActionError(error) {
  const reason = error?.reason;
  if (reason === 'PIN_LIMIT') return `You can pin up to ${MAX_PINNED} chats. Unpin one first.`;
  if (reason === 'CHAT_ARCHIVED') return 'Unarchive this chat to pin it.';
  if (reason === 'CHAT_NOT_DELETABLE') return 'This chat can’t be deleted.';
  if (reason === 'BLOCK_NOT_AVAILABLE') return 'Only a booking chat with a customer can be blocked.';
  // Pinning a chat that was deleted on another phone.
  if (reason === 'CHAT_DELETED') return 'This chat is no longer available.';
  if (error?.status === 403 || error?.status === 404) return 'This chat is no longer available.';
  return 'That didn’t go through. Check your connection and try again.';
}

/** Who blocked whom, from a refused send: the chat screen then shows why instead of the message box. */
export function blockFromError(error) {
  if (error?.reason === 'CHAT_BLOCKED_BY_YOU') return 'BY_ME';
  if (error?.reason === 'CHAT_BLOCKED') return 'BY_THEM';
  return null;
}

/** What the chat screen shows in place of the message box while the chat is blocked. */
export function blockedNotice(blocked, name = '') {
  const who = String(name || '').trim() || 'this customer';
  if (blocked === 'BY_ME') return { title: `You blocked ${who}`, body: 'Neither of you can send messages here. Unblock to message again.', action: 'unblock', actionLabel: 'Unblock' };
  if (blocked === 'BY_THEM') return { title: `You can’t message ${who} here`, body: 'The booking itself is unchanged, and the Keystone team has been told. Contact Keystone support about anything the booking needs.', action: 'booking', actionLabel: 'Open the booking' };
  return null;
}
