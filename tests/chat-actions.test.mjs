import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { rowsAfterPage, applyChatAction, blockFromError, blockedNotice, chatActionConfirm, chatActionError, chatActions, orderChats, withLocalChanges } from '../services/chat-actions.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const booking = { id: 'b1', type: 'BOOKING_DIRECT', updatedAt: '2026-12-29T10:00:00Z' };

test('a booking chat offers pin, archive, block and delete; event and support chats cannot be blocked', () => {
  assert.deepEqual(chatActions(booking, 'Priya').map(a => a.key), ['pin', 'archive', 'block', 'delete']);
  assert.equal(chatActions(booking, 'Priya').find(a => a.key === 'block').label, 'Block Priya');
  assert.deepEqual(chatActions({ ...booking, pinned: true, blocked: 'BY_ME' }, 'Priya').map(a => a.key), ['unpin', 'archive', 'unblock', 'delete']);
  assert.deepEqual(chatActions({ ...booking, archived: true }).map(a => a.key), ['unarchive', 'block', 'delete']);
  assert.deepEqual(chatActions({ id: 'e', type: 'EVENT_COORDINATION' }).map(a => a.key), ['pin', 'archive', 'delete']);
  // Keystone Support is pinned at the top of Messages by itself, with no actions (as in the customer app).
  assert.deepEqual(chatActions({ id: 's', type: 'CUSTOMER_SUPPORT' }), []);
  assert.deepEqual(chatActions(null), []);
});

test('block and delete are asked about first, and say the booking and Keystone\'s record stay', () => {
  assert.match(chatActionConfirm('delete', 'Priya').message, /Priya keeps their copy, and Keystone keeps a record/);
  assert.match(chatActionConfirm('block', 'Priya').message, /The booking stays as it is, and the Keystone team will be told/);
  assert.equal(chatActionConfirm('archive'), null);
});

test('actions show at once, survive a reload that set off before them, and pinned chats lead the list', () => {
  const other = { id: 'b2', type: 'BOOKING_DIRECT', updatedAt: '2026-12-29T11:00:00Z' };
  assert.deepEqual(applyChatAction([booking, other], 'b2', 'archive').map(r => r.id), ['b1']);
  const changes = new Map([['b1', { key: 'pin', at: 2000 }], ['b2', { key: 'delete', at: 2000 }]]);
  assert.deepEqual(withLocalChanges([booking, other], changes, 1000).map(r => [r.id, Boolean(r.pinned)]), [['b1', true]]);
  assert.deepEqual(withLocalChanges([booking, other], changes, 3000).map(r => r.id), ['b1', 'b2']);
  const pinned = { id: 'p', updatedAt: '2026-12-28T00:00:00Z', pinned: true, pinnedAt: '2026-12-29T09:00:00Z' };
  assert.deepEqual(orderChats([booking, other, pinned]).map(r => r.id), ['p', 'b2', 'b1']);
});

test('an action still under way survives every reload, and re-applied pins keep the order they were tapped in', () => {
  const a = { id: 'a', updatedAt: '2026-12-29T10:00:00Z' }, b = { id: 'b', updatedAt: '2026-12-29T11:00:00Z' };
  // Not confirmed yet (at: Infinity): even a reload that set off after the tap shows it.
  assert.deepEqual(withLocalChanges([a, b], new Map([['a', { key: 'archive', at: Number.POSITIVE_INFINITY, when: 5000 }]]), 9000).map(r => r.id), ['b']);
  // Pin A, pin B, unpin A, pin A: A's change was stored first but tapped last, so A leads, pinned at its tap.
  const changes = new Map([['a', { key: 'pin', at: 4000, when: 3000 }], ['b', { key: 'pin', at: 2500, when: 2000 }]]);
  const rows = orderChats(withLocalChanges([a, b], changes, 1000));
  assert.deepEqual(rows.map(r => r.id), ['a', 'b']);
  assert.equal(rows[0].pinnedAt, new Date(3000).toISOString());
  // No usable time at all: the reload's own, never an invalid date.
  assert.ok(Date.parse(withLocalChanges([a], new Map([['a', { key: 'pin', at: Number.POSITIVE_INFINITY }]]), 0)[0].pinnedAt));
});

test('the screens keep actions on screen, reach every archived chat, and forget deleted chats', async () => {
  const [inbox, archived, chat, cache] = await Promise.all(['app/(tabs)/messages.tsx', 'app/conversations/archived.tsx', 'app/conversations/[id].tsx', 'services/chat-cache.ts'].map(read));
  // Messages: pending until Keystone answers, then confirmed; only the latest list read sets the rows; a quiet refresh, not a full reload.
  assert.match(inbox, /pending=\{key,at:Number\.POSITIVE_INFINITY,when\}/);
  assert.match(inbox, /localChanges\.current\.set\(item\.id,\{key,at:Date\.now\(\),when\}\)/);
  // Each of the three list reads (focus, realtime, quiet) is shown only if no later-numbered read was shown already, and a failed focus
  // read shows its error only then too.
  assert.equal(inbox.match(/seq(<=|>)appliedSeq\.current/g)?.length, 4);
  assert.equal(inbox.match(/appliedSeq\.current=seq;/g)?.length, 3);
  assert.match(inbox, /rowsAfterPage\(prev,next\)/);
  assert.match(inbox, /refreshQuietly\(owner\);\s*\};/);
  assert.equal(inbox.match(/if\(key==='delete'\)chatCache\.forget\(owner,item\.id\);/g)?.length, 2);
  // The Archived row: counted on every refresh, "30+" only with a further page, and always reachable when no chat is left.
  assert.match(inbox, /countArchived\(owner\);\s*void partnerMessaging\.list\(\)/);
  assert.match(inbox, /setArchivedCount\(found\.filter\(hasConversation\)\.length\);setArchivedMore\(found\.length===30&&!!found\.at\(-1\)\?\.cursor\)/);
  // As in the customer app: the Archived row shows whenever a chat is archived (also with no other chat left), except while searching.
  assert.match(inbox, /const archivedRow=\(archivedCount\|\|archivedMore\)&&!searching\?/);
  assert.match(inbox, /const archivedLabel=archivedMore\?`\$\{archivedCount\}\+`:String\(archivedCount\)/);
  // Archived: an action ends any loading state, older chats load on request, and a deleted chat is forgotten.
  assert.match(archived, /\+\+request\.current;setBusy\(false\);/);
  assert.match(archived, /partnerMessaging\.archived\(next\)/);
  assert.match(archived, /'Load earlier conversations'/);
  assert.match(archived, /if\(key==='delete'&&owner\)chatCache\.forget\(owner,item\.id\);/);
  // The cache drops a deleted chat and any read-ahead of it; the chat screen trusts a last page over the cache.
  assert.match(cache, /forget\(userId: string, id: string\) \{\s*session\(userId\);\s*threads\.delete\(id\);\s*inFlight\.delete\(id\);/);
  assert.match(cache, /inFlight\.get\(id\) === token && !threads\.has\(id\)/);
  // Cached messages from before a delete go (whatever the page size), and on a last page so do those the server no longer shows.
  assert.match(chat, /setItems\(old=>mergeMessages\(old\.filter\(m=>visible\(m\)&&\(page\.nextCursor!==null\|\|keep\(m\)\)\),page\.messages\)\)/);
  assert.match(chat, /const cleared=Date\.parse\(details\.clearedAt\?\?''\)\|\|0;/);
  assert.match(chat, /setNextCursor\(current=>!dropped&&current&&page\.nextCursor&&itemsRef\.current\.length>page\.messages\.length\?current:page\.nextCursor\)/);
  // A block lifted on the other side clears within a fallback tick.
  assert.match(chat, /const reconcile=\(\)=>\{[\s\S]*?partnerMessaging\.get\(id\)\.then\(details=>\{[\s\S]*?blocked:details\.blocked\?\?null/);
});

test('refusals read plainly, and a refused send says who blocked whom', () => {
  assert.match(chatActionError({ reason: 'PIN_LIMIT' }), /up to 3 chats/);
  assert.match(chatActionError({ status: 404 }), /no longer available/);
  assert.match(chatActionError({ status: 409, reason: 'CHAT_DELETED' }), /no longer available/);
  assert.equal(blockFromError({ status: 403, reason: 'CHAT_BLOCKED' }), 'BY_THEM');
  assert.equal(blockFromError({ status: 403, reason: 'CHAT_BLOCKED_BY_YOU' }), 'BY_ME');
  assert.equal(blockFromError({ status: 403 }), null);
  assert.equal(blockedNotice('BY_THEM', 'Priya').action, 'booking');
  assert.equal(blockedNotice('BY_ME', 'Priya').title, 'You blocked Priya');
  assert.equal(blockedNotice(null), null);
});

test('the screens use the actions: long press and the Archived row in Messages, the Archived screen, and the blocked bar', async () => {
  const [inbox, archived, chat, layout, service] = await Promise.all(['app/(tabs)/messages.tsx', 'app/conversations/archived.tsx', 'app/conversations/[id].tsx', 'app/_layout.tsx', 'services/partner-messaging.ts'].map(read));
  assert.match(inbox, /onLongPress=\{\(\)=>setMenuFor\(item\)\}/);
  assert.match(inbox, /<ChatActionsSheet item=\{menuFor\}/);
  assert.match(inbox, /onPress=\{\(\)=>open\('\/conversations\/archived'\)\}/);
  assert.match(inbox, /orderChats\(withLocalChanges\(fetched,localChanges\.current,startedAt\)\)/);
  assert.match(inbox, /\{\(\)=><>\s*\{archivedRow\}/);
  assert.match(archived, /partnerMessaging\.archived\(\)/);
  assert.match(layout, /'conversations\/archived','conversations\/\[id\]'/);
  // A send refused for a block shows the bar, not an error; the hook sits above the screen's early return.
  assert.match(chat, /const block=blockFromError\(cause\);\s*if\(block\)\{setConversation/);
  assert.ok(chat.indexOf('const [unblocking,setUnblocking]=useState(false);') < chat.indexOf('if(error&&!conversation)return'));
  assert.match(chat, /\{canWrite&&blockNote\?<View/);
  assert.match(service, /`\/conversations\/\$\{encodeURIComponent\(id\)\}\/\$\{action\}`/);
});

test('a quiet refresh keeps the older loaded rows after the fresh first page, by place in the list, not by index', () => {
  const row = (id, at, extra = {}) => ({ id, type: 'BOOKING_DIRECT', cursor: `${at}:${id}`, ...extra });
  const page = Array.from({ length: 30 }, (_, i) => row(`n${String(i).padStart(2, '0')}`, 2000 - i));
  const older = [row('o1', 1900), row('o2', 1800)];
  // A new chat pushed the old page-1 end (at 1971) out of page 1: it is older than the page's end, so it stays.
  const prev = [...page.slice(1), row('pushed', 1970), ...older];
  assert.deepEqual(rowsAfterPage(prev, page).map(r => r.id), ['pushed', 'o1', 'o2']);
  // A page shorter than a full page is the whole list: nothing else is kept (a chat that left is not).
  assert.deepEqual(rowsAfterPage([...page.slice(0, 5), row('gone', 100)], page.slice(0, 5)), []);
  // Pinned rows are on page 1 only, and rows without a cursor are not guessed at.
  assert.deepEqual(rowsAfterPage([{ id: 'pin', cursor: 'p1:pin', pinned: true }, { id: 'x' }], page), []);
  // A chat pinned here (not yet confirmed) keeps its place; one just unpinned gets back its activity cursor and is kept too.
  assert.deepEqual(rowsAfterPage([row('mine', 1500, { pinned: true })], page).map(r => r.id), ['mine']);
  const unpinned = applyChatAction([{ id: 'u', cursor: 'p9:u', pinned: true, updatedAt: new Date(1500).toISOString() }], 'u', 'unpin')[0];
  assert.equal(unpinned.cursor, '1500:u');
  assert.deepEqual(rowsAfterPage([unpinned], page).map(r => r.id), ['u']);
});

test('the chat screen keeps what came in while it loaded, and drops only cached messages the server no longer shows', async () => {
  const chat = await read('app/conversations/[id].tsx');
  assert.match(chat, /const known=new Set\(itemsRef\.current\.map\(m=>m\.id\)\);/);
  assert.match(chat, /const keep=\(m:PartnerMessage\)=>inPage\.has\(m\.id\)\|\|!known\.has\(m\.id\);/);
  assert.ok(chat.indexOf('itemsRef.current=items;') < chat.indexOf('if(error&&!conversation)return'));
});

test('the chat header has WhatsApp\'s three-dot menu with the same actions; Messages shows them as it comes back into view', async () => {
  const [chat, inbox, cache, sheet] = await Promise.all(['app/conversations/[id].tsx', 'app/(tabs)/messages.tsx', 'services/chat-cache.ts', 'components/ChatActionsSheet.tsx'].map(read));
  assert.match(chat, /\{hasMenu\?<Pressable onPress=\{\(\)=>setMenuOpen\(true\)\} accessibilityRole="button" accessibilityLabel="Chat options"/);
  assert.match(chat, /<Icon name="more"/);
  assert.match(chat, /const menuItem=conversation&&conversation\.access==='participant'&&conversation\.id===id\?conversation:null;/);
  assert.match(chat, /chatCache\.noteAction\(owner,id,key,result\.blocked\?\?null\);/);
  // One action at a time; back to Messages only from this chat; an older details read cannot undo the action; unarchive is shown.
  assert.match(chat, /if\(!id\|\|!owner\|\|acting\.current\)return;/);
  assert.match(chat, /if\(inFront\.current&&shownFor\.current===`\$\{id\}\|\$\{owner\}`\)/);
  assert.match(chat, /acted\.current!==actedBefore&&current\?\{\.\.\.details,pinned:current\.pinned,archived:current\.archived,blocked:current\.blocked\}:details/);
  assert.match(chat, /if\(key==='archive'\|\|key==='unarchive'\)setConversation\(current=>current\?\{\.\.\.current,archived:key==='archive'/);
  assert.match(chat, /onAccessRevoked:\(\)=>\{setItems\(\[\]\);setConversation\(undefined\);setMenuOpen\(false\);/);
  // Messages takes noted actions as its own, for every read that set off before them; unarchive is left to the next read.
  assert.match(inbox, /chatCache\.takeActions\(owner\)\.filter\(note=>note\.key!=='unarchive'\)/);
  assert.match(inbox, /localChanges\.current\.set\(note\.id,\{key:note\.key,at:note\.at,when:note\.at\}\)/);
  assert.ok(chat.indexOf('const [menuOpen,setMenuOpen]=useState(false);') < chat.indexOf('if(error&&!conversation)return'));
  assert.match(inbox, /const noted=takeNoted\(owner\);/);
  assert.match(cache, /noteAction\(userId: string, id: string, key: ChatAction/);
  assert.match(cache, /takeActions\(userId: string\)/);
  assert.match(sheet, /item:Pick<PartnerConversation,'id'\|'type'>/);
});

test('a customer chat outside any booking can be blocked like a booking chat; team chats cannot', () => {
  assert.deepEqual(chatActions({ id: 'd1', type: 'DIRECT', updatedAt: '2026-12-30T10:00:00Z' }, 'Priya').map(a => a.key), ['pin', 'archive', 'block', 'delete']);
  assert.deepEqual(chatActions({ id: 'd1', type: 'DIRECT', blocked: 'BY_ME' }, 'Priya').map(a => a.key), ['pin', 'archive', 'unblock', 'delete']);
  assert.equal(chatActions({ id: 'e1', type: 'EVENT_COORDINATION' }).some(a => a.key === 'block'), false);
});
