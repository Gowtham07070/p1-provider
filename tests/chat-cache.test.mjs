import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('chats open instantly from the cache and refresh behind, like WhatsApp', async () => {
  const [cache, chat, inbox, auth] = await Promise.all([read('services/chat-cache.ts'), read('app/conversations/[id].tsx'), read('app/(tabs)/messages.tsx'), read('providers/AuthProvider.tsx')]);
  // The chat starts from what was last seen; the full placeholder is only for a chat nothing is known about.
  assert.match(chat, /useState<PartnerConversationDetails\|undefined>\(\(\)=>cached\?\.details\)/);
  assert.match(chat, /useState<PartnerMessage\[\]>\(\(\)=>cached\?\.messages\?\?\[\]\)/);
  assert.match(chat, /if\(loading&&!conversation&&!summary\)return <Loading variant="chat"/);
  // Opening a chat no longer wipes it on the first render.
  assert.match(chat, /if\(shownFor\.current===key\)return;/);
  assert.match(chat, /chatCache\.setThread\(user\.id,id,\{details:conversation,messages:items,nextCursor\}\)/);
  // The inbox draws from the cache and reads the newest chats ahead, without marking them read.
  assert.match(inbox, /useState<PartnerConversation\[\]>\(\(\)=>chatCache\.list\(user\?\.id\)\?\?\[\]\)/);
  assert.match(inbox, /chatCache\.prefetch\(user\.id,rows\.map\(row=>row\.id\)\)/);
  assert.match(cache, /Promise\.all\(\[partnerMessaging\.get\(id\), partnerMessaging\.messages\(id\)\]\)/);
  assert.doesNotMatch(cache, /markRead/);
  // One account only, in memory only, emptied at sign-out.
  assert.match(cache, /if \(owner !== userId\) \{ owner = userId; list = undefined; threads\.clear\(\); inFlight\.clear\(\); noted = \[\]; \}/);
  assert.doesNotMatch(cache, /SecureStore|AsyncStorage|expo-file-system/);
  assert.equal(auth.match(/chatCache\.clear\(\);/g)?.length, 3);
});
