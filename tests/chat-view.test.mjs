import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chatDay, chatRows, chatTitle, deliveryMark, hasConversation, initials, previewText } from '../services/chat-view.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const me = 'me', her = 'her';
const now = new Date(2026, 11, 16, 18, 0);
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();

test('a chat is titled by who it is with, and previews say "You:" for my own last message', () => {
  const booking = { type: 'BOOKING_DIRECT', participants: [{ userId: me, name: 'Test Partner' }, { userId: her, name: 'Meera Iyer' }], lastMessage: { body: ' Hi  there ', senderId: me } };
  assert.equal(chatTitle(booking, me), 'Meera Iyer');
  assert.equal(chatTitle({ type: 'EVENT_COORDINATION' }, me), 'Event team');
  assert.equal(chatTitle({ type: 'BOOKING_DIRECT', participants: [] }, me), 'Booking chat');
  assert.equal(previewText(booking, me), 'You: Hi there');
  assert.equal(previewText({ lastMessage: { body: 'Sure', senderId: her } }, me), 'Sure');
  assert.equal(previewText({}, me), 'No messages yet');
  assert.equal(initials('Meera Iyer'), 'MI');
  assert.equal(initials('Keystone'), 'KE');
});

test('days read like WhatsApp', () => {
  assert.equal(chatDay(at(16, 9), now), 'Today');
  assert.equal(chatDay(at(15, 9), now), 'Yesterday');
  assert.ok(chatDay(new Date(2026, 10, 2).toISOString(), now).includes('2026'));
});

test('bubbles group by sender within five minutes, and a day separator sits above each day', () => {
  const newestFirst = [
    { id: '4', senderId: me, type: 'TEXT', createdAt: at(16, 10, 3) },
    { id: '3', senderId: me, type: 'TEXT', createdAt: at(16, 10, 1) },
    { id: '2', senderId: her, type: 'TEXT', createdAt: at(16, 10, 0) },
    { id: '1', senderId: null, type: 'SYSTEM', createdAt: at(15, 9) },
  ];
  const rows = chatRows(newestFirst, now);
  assert.deepEqual(rows.map(r => r.kind === 'day' ? `day:${r.label}` : `${r.key}:${r.first ? 'F' : ''}${r.last ? 'L' : ''}`),
    ['4:L', '3:F', '2:FL', 'day:Today', '1:FL', 'day:Yesterday']);
  assert.equal(rows[4].kind, 'system');
});

test('my messages show a clock while held, two ticks when delivered, and blue ticks once read', () => {
  assert.equal(deliveryMark({ senderId: me, deliveryStatus: 'PENDING' }, me), 'pending');
  assert.equal(deliveryMark({ senderId: me, deliveryStatus: 'DELIVERED', seq: 5 }, me, 4), 'delivered');
  assert.equal(deliveryMark({ senderId: me, deliveryStatus: 'DELIVERED', seq: 5 }, me, 5), 'read');
  assert.equal(deliveryMark({ senderId: her }, me), null);
});

test('the chat screen: event wallpaper, a list that opens at the newest message, and a WhatsApp-style composer', async () => {
  const [chat, wallpaper, inbox] = await Promise.all([read('app/conversations/[id].tsx'), read('ui/ChatWallpaper.tsx'), read('app/(tabs)/messages.tsx')]);
  assert.match(chat, /<ChatWallpaper\/>/);
  assert.match(chat, /inverted\s+data=\{rows\}/);
  assert.match(chat, /accessibilityLabel="Go to the newest message"/);
  assert.match(chat, /placeholder="Message"/);
  // The background is a ready-made image repeated by the system, never drawn at run time.
  assert.match(wallpaper, /require\('\.\.\/assets\/chat\/wallpaper-light\.png'\)/);
  assert.match(wallpaper, /require\('\.\.\/assets\/chat\/wallpaper-dark\.png'\)/);
  assert.doesNotMatch(wallpaper, /react-native-svg/);
  assert.match(wallpaper, /pointerEvents="none"/);
  for (const theme of ['light', 'dark']) for (const scale of ['', '@2x', '@3x']) {
    const png = await readFile(new URL(`../assets/chat/wallpaper-${theme}${scale}.png`, import.meta.url));
    assert.equal(png.readUInt32BE(16), { '': 360, '@2x': 720, '@3x': 1080 }[scale], `${theme}${scale} is the wrong size`);
    assert.ok(png.length < 200 * 1024, `${theme}${scale} is too heavy`);
  }
  // Messages is laid out as in the customer app: a plain search box, Keystone Support pinned on top, then the same chat rows.
  assert.match(inbox, /accessibilityLabel="Search messages" returnKeyType="search" placeholder="Search"/);
  assert.match(inbox, /<ConvoRow support name="Keystone Support" item=\{support\}/);
  assert.match(inbox, /<ConvoRow key=\{item\.id\} name=\{chatTitle\(item,me\)\}/);
  assert.doesNotMatch(inbox, /<Chip |RefreshControl/, 'no filter chips or pull to refresh: the customer app has none');
});

test('the keyboard never shows a white band in a chat, and the time sits in the bubble corner', async () => {
  const [chat, keyboard] = await Promise.all([read('app/conversations/[id].tsx'), read('ui/keyboard.tsx')]);
  // The wallpaper fills everything under the header, the message box floats on it, and the home-indicator room goes when the keyboard opens.
  assert.doesNotMatch(chat, /SafeAreaView/);
  assert.match(chat, /<KeyboardAvoidingView style=\{styles\.safe\} behavior=\{keyboardBehavior\('screen'\)\}>\s*<ChatWallpaper\/>/);
  assert.match(chat, /const bottom=keyboardOpen\?8:Math\.max\(insets\.bottom,8\);/);
  // While the chat is open, the root behind the keyboard takes the chat's colour.
  assert.match(chat, /setKeyboardBackdrop\(ground\);return\(\)=>setKeyboardBackdrop\(null\)/);
  assert.match(keyboard, /backdrop \? \{ backgroundColor: backdrop \} : null/);
  // The time is pinned to the corner, with invisible room kept for it at the end of the text.
  assert.match(chat, /meta:\{position:'absolute',right:8,bottom:6/);
  assert.match(chat, /<Text style=\{styles\.spacer\}>\{mine\?SPACER_MINE:SPACER_THEIRS\}<\/Text>/);
});

test('the wallpaper is drawn like WhatsApp: an even scatter, one soft colour, one line weight', async () => {
  const script = await read('scripts/chat-wallpaper.mjs');
  assert.match(script, /vector-effect="non-scaling-stroke"/);
  assert.match(script, /if \(!fits\(x, y, r, 9\)\) continue;/);
  assert.match(script, /function apart\(a, b\)/);
  assert.match(script, /light: \{ ground: '#F3EEE6', ink: '#DCD2C3' \}/);
});

test('bubbles carry WhatsApp’s tail and the send button its paper plane; the wallpaper tiles itself on Android', async () => {
  const [chat, wallpaper] = await Promise.all([read('app/conversations/[id].tsx'), read('ui/ChatWallpaper.tsx')]);
  assert.match(chat, /\{item\.first\?<Svg width=\{8\} height=\{13\} style=\{mine\?styles\.tailMine:styles\.tailTheirs\}>/);
  assert.match(chat, /item\.first&&\(mine\?\{borderTopRightRadius:0\}:\{borderTopLeftRadius:0\}\)/);
  assert.match(chat, /<Path d="M3\.4 20\.4 21 12 3\.4 3\.6/);
  assert.match(chat, /conversation\?\.contactSharing==='RESTRICTED'&&!rows\.some\(row=>row\.kind==='system'\)/);
  // Android does not repeat an image by itself: the tiles are laid out edge to edge.
  assert.doesNotMatch(wallpaper, /resizeMode="repeat"/);
  assert.match(wallpaper, /left: \(i % cols\) \* TILE, top: Math\.floor\(i \/ cols\) \* TILE, width: TILE, height: TILE/);
});

test('sending keeps the keyboard up, like WhatsApp', async () => {
  const chat = await read('app/conversations/[id].tsx');
  // The box is never made read-only (that drops the Android keyboard) and empties as soon as Send is tapped.
  assert.doesNotMatch(chat, /editable=\{!sending\}/);
  assert.match(chat, /setDraft\(''\);sendTyping\(id,false\);\s*try\{\s*const confirmed=await partnerMessaging\.send/);
  // A failed send gives the text back without overwriting anything new.
  assert.match(chat, /setDraft\(current=>current\|\|body\);/);
});

test('a customer is listed in Messages only once someone has written, not when the chat was only opened', async () => {
  assert.equal(hasConversation({ type: 'BOOKING_DIRECT', lastMessage: null, unreadCount: 0 }), false);
  assert.equal(hasConversation({ type: 'BOOKING_DIRECT' }), false);
  assert.equal(hasConversation(null), false);
  assert.equal(hasConversation({ type: 'BOOKING_DIRECT', lastMessage: { body: 'Hi', senderId: her } }), true);
  // A removed message is still a conversation that happened.
  assert.equal(hasConversation({ type: 'BOOKING_DIRECT', lastMessage: { body: null, senderId: her } }), true);
  assert.equal(hasConversation({ type: 'EVENT_COORDINATION', lastMessage: null, unreadCount: 1 }), true);
  const inbox = await read('app/(tabs)/messages.tsx');
  // Keystone Support has its own pinned row, so it is never listed again below.
  assert.match(inbox, /const visible=useMemo\(\(\)=>rows\.filter\(row=>row\.type!=='CUSTOMER_SUPPORT'&&hasConversation\(row\)\),\[rows\]\)/);
  assert.match(inbox, /const shown=useMemo\(\(\)=>searching\?visible\.filter\(matches\):visible/);
  assert.match(inbox, /Customer chats show once someone writes/);
  // Empty chats are still watched, so the row appears the moment the first message arrives.
  assert.match(inbox, /const watchIds=rows\.slice\(0,30\)/);
});

test('messaging any time: a customer chat outside a booking is named by the customer, and vendors can open one from a lead, an enquiry, a quote or any booking', async () => {
  assert.equal(chatTitle({ type: 'DIRECT', participants: [{ userId: 'c1', role: 'CUSTOMER', name: 'Priya' }, { userId: me, role: 'PROVIDER', name: 'Me' }] }, me), 'Priya');
  assert.equal(chatTitle({ type: 'DIRECT', participants: [] }, me), 'Customer chat');
  const { conversationKind } = await import('../services/tab-view.mjs');
  assert.equal(conversationKind('DIRECT'), 'Customer');

  const client = await read('services/client.ts');
  assert.match(client, /openDirect: \(target: \{ requestId\?: string; quotationId\?: string; bookingId\?: string \}\) => api\.post<Conversation>\('\/conversations\/direct', target\)\.then\(data\)/);
  const button = await read('components/MessageCustomerButton.tsx');
  assert.match(button, /const chat = await chats\.openDirect\(target\);/);
  assert.match(button, /router\.push\(`\/conversations\/\$\{encodeURIComponent\(chat\.id\)\}` as never\);/);
  assert.match(button, /if \(opening\.current\) return;/, 'one open at a time');
  assert.match(await read('app/leads/[id].tsx'), /<MessageCustomerButton target=\{\{ requestId: lead\.requestId \}\} \/>/);
  assert.match(await read('app/enquiries/[inquiryId].tsx'), /<MessageCustomerButton target=\{\{ requestId: inquiry\.id \}\} \/>/);
  assert.match(await read('app/quotations/[quotationId].tsx'), /<MessageCustomerButton target=\{\{ quotationId: data\.id \}\} \/>/);
  const booking = await read('app/bookings/[bookingId].tsx');
  assert.doesNotMatch(booking, /canMessage/, 'a booking always offers the chat, whatever its state');
  assert.match(booking, /<View style=\{\{ marginTop: 20 \}\}><Button label="Message the customer"/);
});

test('Keystone Support is pinned at the top of Messages, opened by Keystone once, and drawn as in the customer app', async () => {
  const [inbox, chat, service, row, archived] = await Promise.all([read('app/(tabs)/messages.tsx'), read('app/conversations/[id].tsx'), read('services/partner-messaging.ts'), read('components/ConvoRow.tsx'), read('app/conversations/archived.tsx')]);
  // Keystone keeps ONE support chat per partner: the same chat comes back every time it is opened.
  assert.match(service, /api\.post<PartnerConversationDetails>\('\/support\/conversations',\{category:'OTHER'\},\{signal\}\)/);
  assert.match(service, /data\.type!=='CUSTOMER_SUPPORT'/);
  // Before the chat exists the row opens /conversations/support, which asks Keystone for it and puts the chat in its place.
  assert.match(inbox, /open\(support\?`\/conversations\/\$\{encodeURIComponent\(support\.id\)\}`:'\/conversations\/support'\)/);
  assert.match(chat, /return id==='support'\?<OpenSupport\/>:<ConversationDetails\/>;/);
  assert.match(chat, /router\.replace\(`\/conversations\/\$\{encodeURIComponent\(chat\.id\)\}` as never\)/);
  assert.match(archived, /row\.type!=='CUSTOMER_SUPPORT'&&hasConversation\(row\)/);
  // Drawn with Keystone's logo on the brand gradient, and the staff member's name on their first bubble.
  assert.match(row, /colors=\{support\?t\.brandGradient:colors\}/);
  assert.match(chat, /const title=isSupport\?'Keystone Support':chatTitle\(known,user\?\.id\)/);
  assert.match(chat, /item\.first&&!mine&&isSupport\?<Text style=\{\[styles\.sender,\{color:t\.link\}\]\}>/);
  // The customer app's composer and notes: a gradient send button, and the blocked and read-only notes as cards on the wallpaper.
  assert.match(chat, /<LinearGradient colors=\{t\.buttonFace\} start=\{GRADIENT_120\.start\} end=\{GRADIENT_120\.end\} style=\{styles\.sendFace\}>/);
  assert.match(chat, /<View accessibilityLiveRegion="polite" style=\{\[styles\.card,\{backgroundColor:theirsBg\}\]\}>/);
  assert.match(chat, /No messages yet\. Say hello below\./);
});
