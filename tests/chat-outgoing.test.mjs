import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as chatActions from '../services/chat-actions.mjs';
import * as chatMedia from '../services/chat-media.mjs';
import * as readiness from '../services/provider-readiness.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const MIB = 1024 * 1024;
const CHAT = '11111111-1111-4111-8111-111111111111';
const FILE_A = '33333333-3333-4333-8333-333333333333';
const MESSAGE = '44444444-4444-4444-8444-444444444444';
const photo = { uri: 'file:///cache/ImagePicker/a.jpg', name: 'a.jpg', size: 999, mimeType: 'image/jpeg', kind: 'IMAGE' };

/** Loads a TypeScript service the way Metro would, with its imports replaced by the given stand-ins. */
async function load(path, modules) {
  const js = ts.transpileModule(await read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, setTimeout, clearTimeout, URL, AbortController, require: name => {
    if (name in modules) return modules[name];
    throw new Error(`Unexpected module ${name}`);
  } });
  return module.exports;
}
/** Waits (a few turns of the event loop at most) until `done()` holds. */
async function until(done) {
  for (let i = 0; i < 200; i += 1) {
    if (done()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail('timed out waiting');
}

/** services/chat-outgoing.ts with its uploads, sends and the phone's files stood in for. */
async function outgoingHarness() {
  const h = {
    alerts: [], discarded: [], kept: [], sent: [], places: [], sendErrors: [],
    upload: async (_chat, _file, options) => { options.onMediaId?.(FILE_A); return FILE_A; },
  };
  h.store = await load('services/chat-outgoing.ts', {
    'react-native': { Alert: { alert: (...args) => h.alerts.push(args) } },
    './api': { friendlyError: cause => cause?.message ?? 'Failed.' },
    './chat-actions.mjs': chatActions,
    './chat-media': { prepareForUpload: async file => file, rememberLocalCopy: (mediaId, uri) => h.kept.push([mediaId, uri]) },
    './chat-media.mjs': chatMedia,
    './chat-upload': { uploadChatFile: (...args) => h.upload(...args) },
    './picked-files': { discardPickedFile: uri => h.discarded.push(uri) },
    './partner-messaging': { partnerMessaging: {
      sendAttachments: async (...args) => { h.sent.push(args); if (h.sendErrors.length) throw h.sendErrors.shift(); return { id: MESSAGE, senderId: 'me', createdAt: '2026-12-29T10:00:00Z', clientMessageId: args[3] }; },
      sendLocation: async (...args) => { h.places.push(args); return { id: MESSAGE, senderId: 'me', createdAt: '2026-12-29T10:00:00Z', clientMessageId: args[2] }; },
    } },
  });
  return h;
}
const screen = (into, ownerId = 'me') => ({ conversationId: CHAT, ownerId, onConfirmed: message => into.push(message), onBlocked: block => into.push({ block }) });

test('a message on its way outlives the chat screen: left and opened again, the chat still shows it, and Tap to retry sends it there', async () => {
  const h = await outgoingHarness();
  const { chatOutgoing } = h.store;
  let online = false;
  h.upload = async (_chat, _file, options) => { if (!online) throw new Error('No connection.'); options.onMediaId?.(FILE_A); return FILE_A; };
  const left = [];
  const leave = chatOutgoing.attach(screen(left));
  let told = 0;
  chatOutgoing.subscribe(() => { told += 1; });
  chatOutgoing.enqueue(CHAT, 'me', [photo], 'The stage', null);
  await until(() => chatOutgoing.snapshot()[0]?.state === 'failed');
  assert.ok(told > 0);
  leave();
  // The chat opened again: a new screen sees the same message, failed, with why.
  const back = [];
  chatOutgoing.attach(screen(back));
  const [item] = chatOutgoing.snapshot();
  assert.equal(item.error, 'No connection.');
  assert.equal(item.caption, 'The stage');
  online = true;
  chatOutgoing.retry(item.key);
  await until(() => chatOutgoing.snapshot().length === 0);
  // Sent under the same retry key, and confirmed to the screen on show now (not the one that was left).
  assert.deepEqual(h.sent, [[CHAT, [FILE_A], 'The stage', item.key]]);
  assert.deepEqual(back.map(message => message.id), [MESSAGE]);
  assert.equal(left.length, 0);
  // Its photo stays on the phone to be shown from there.
  assert.deepEqual(h.kept, [[FILE_A, photo.uri]]);
});

test('Remove, another account and sign-out take messages away with their copies, and stop an upload in progress', async () => {
  const h = await outgoingHarness();
  const { chatOutgoing } = h.store;
  h.upload = async () => { throw new Error('No connection.'); };
  chatOutgoing.enqueue(CHAT, 'me', [photo], '', null);
  await until(() => chatOutgoing.snapshot()[0]?.state === 'failed');
  chatOutgoing.remove(chatOutgoing.snapshot()[0].key);
  assert.equal(chatOutgoing.snapshot().length, 0);
  assert.deepEqual(h.discarded, [photo.uri]);

  chatOutgoing.enqueue(CHAT, 'me', [photo], '', null);
  await until(() => chatOutgoing.snapshot()[0]?.state === 'failed');
  chatOutgoing.keepOwner('someone-else');
  assert.equal(chatOutgoing.snapshot().length, 0);

  let signal = null;
  h.upload = (_chat, _file, options) => new Promise((_resolve, reject) => {
    signal = options.signal;
    signal.addEventListener('abort', () => reject(new Error('Upload cancelled.')));
  });
  chatOutgoing.enqueue(CHAT, 'me', [photo], '', null);
  await until(() => signal);
  // Still uploading: Remove is only for one that did not go.
  chatOutgoing.remove(chatOutgoing.snapshot()[0].key);
  assert.equal(chatOutgoing.snapshot().length, 1);
  chatOutgoing.clear();
  assert.equal(signal.aborted, true);
  assert.equal(chatOutgoing.snapshot().length, 0);
  // Nothing is said about a message taken away on purpose, and the next one still goes.
  h.upload = async () => FILE_A;
  chatOutgoing.enqueue(CHAT, 'me', [], '', chatMedia.locationPayload({ latitude: 12.97, longitude: 77.59, kind: 'CURRENT' }));
  await until(() => chatOutgoing.snapshot().length === 0);
  assert.equal(h.places.length, 1);
  assert.equal(h.alerts.length, 0);
});

test('refused because the booking is not confirmed, the partner is told why; refused because the chat is blocked, the chat shows it', async () => {
  const h = await outgoingHarness();
  const { chatOutgoing } = h.store;
  const shown = [];
  chatOutgoing.attach(screen(shown));
  h.upload = async () => { throw Object.assign(new Error('Not allowed.'), { status: 422, reason: 'ATTACHMENT_NOT_PERMITTED' }); };
  chatOutgoing.enqueue(CHAT, 'me', [photo], '', null);
  await until(() => chatOutgoing.snapshot().length === 0);
  assert.deepEqual(h.alerts, [[chatMedia.MEDIA_LOCKED_TITLE, chatMedia.MEDIA_LOCKED_MESSAGE]]);
  h.upload = async () => { throw Object.assign(new Error('Blocked.'), { status: 403, reason: 'CHAT_BLOCKED' }); };
  chatOutgoing.enqueue(CHAT, 'me', [photo], '', null);
  await until(() => chatOutgoing.snapshot().length === 0);
  assert.deepEqual(shown, [{ block: 'BY_THEM' }]);
});

test('files Keystone would not attach are uploaded again when they waited too long, or their check is waited for again, then sent', async () => {
  const h = await outgoingHarness();
  const { chatOutgoing } = h.store;
  const uploads = [];
  h.upload = async (_chat, _file, options) => { uploads.push([options.uploadKey, options.mediaId]); options.onMediaId?.(FILE_A); return FILE_A; };
  const conflict = (reason, message) => Object.assign(new Error(message), { status: 409, code: 'CONFLICT', reason });
  h.sendErrors.push(conflict('MEDIA_EXPIRED', 'That file was not attached in time. Upload it again.'), conflict('MEDIA_NOT_READY', 'The file is scanning and cannot be attached yet.'));
  chatOutgoing.enqueue(CHAT, 'me', [photo], 'The stage', null);
  await until(() => chatOutgoing.snapshot()[0]?.state === 'failed');
  // Not attached in time: each file is uploaded again, under a new upload key (Keystone keeps the old key's upload).
  let [item] = chatOutgoing.snapshot();
  assert.equal(item.error, 'These files waited too long to be sent and must be uploaded again. Tap to retry.');
  assert.deepEqual([item.files[0].mediaId, item.files[0].ready], [undefined, false]);
  assert.notEqual(item.files[0].uploadKey, uploads[0][0]);
  assert.match(item.files[0].uploadKey, /^chat-[0-9a-f]{32}$/);
  chatOutgoing.retry(item.key);
  await until(() => h.sent.length === 2 && chatOutgoing.snapshot()[0]?.state === 'failed');
  assert.deepEqual(uploads[1], [item.files[0].uploadKey, undefined]);
  // Still being checked: Tap to retry waits for the same upload's check, without uploading it again.
  [item] = chatOutgoing.snapshot();
  assert.equal(item.error, 'Keystone is still checking these files. Tap to retry in a moment; they won’t be uploaded again.');
  assert.deepEqual([item.files[0].mediaId, item.files[0].ready], [FILE_A, false]);
  chatOutgoing.retry(item.key);
  await until(() => chatOutgoing.snapshot().length === 0);
  assert.deepEqual(uploads[2], [item.files[0].uploadKey, FILE_A]);
  // Every try was the same message (one retry key), never a second one.
  assert.deepEqual(h.sent.map(args => args[3]), [item.key, item.key, item.key]);
  assert.equal(h.alerts.length, 0);
});

test('the chat screen reads the messages on their way from the shared list, so leaving it never loses them', async () => {
  const [hook, auth] = await Promise.all([read('components/chat/useChatMedia.tsx'), read('providers/AuthProvider.tsx')]);
  assert.match(hook, /const all = useSyncExternalStore\(chatOutgoing\.subscribe, chatOutgoing\.snapshot\);/);
  assert.match(hook, /return chatOutgoing\.attach\(\{/);
  assert.doesNotMatch(hook, /useRef<Outgoing\[\]>|uploadChatFile/);
  // Signing out, or a session that expired, stops and forgets them (and the chat photos expo-image keeps on disk).
  assert.equal(auth.match(/chatCache\.clear\(\); clearChatMedia\(\); clearPickedFiles\(\);/g)?.length, 2);
  assert.match(auth, /function clearChatMedia\(\) \{\n  chatOutgoing\.clear\(\);\n  void Image\.clearDiskCache\(\)\.catch\(\(\) => undefined\);\n  void Image\.clearMemoryCache\(\)\.catch\(\(\) => undefined\);/);
});

async function mediaHarness({ renewTo = 'new', gate = false, accepts = token => token === 'new' } = {}) {
  const h = { stored: 'old', gets: 0, downloads: [], files: new Map(), release: null };
  const join = parts => parts.map(part => part?.uri ?? part).join('/');
  class MockFile {
    constructor(...parts) { this.uri = join(parts); }
    get exists() { return h.files.has(this.uri); }
    get size() { return h.files.get(this.uri) ?? 0; }
    delete() { h.files.delete(this.uri); }
    async move(target) { h.files.set(target.uri, h.files.get(this.uri)); h.files.delete(this.uri); }
    static async downloadFileAsync(_url, part, { headers }) {
      h.downloads.push(headers.Authorization);
      if (!accepts(headers.Authorization.replace('Bearer ', ''))) throw new Error('401');
      h.files.set(part.uri, 2048);
      return part;
    }
  }
  class MockDirectory { constructor(...parts) { this.uri = join(parts); } create() {} }
  h.media = await load('services/chat-media.ts', {
    'expo-document-picker': {}, 'expo-image-picker': {},
    'expo-file-system': { File: MockFile, Directory: MockDirectory, Paths: { cache: { uri: 'file:///cache' } } },
    react: { useCallback: fn => fn, useEffect: () => undefined, useState: value => [value, () => undefined] },
    'react-native': { Alert: {}, Linking: {}, PermissionsAndroid: {}, Platform: { OS: 'android' } },
    './api': {
      api: { get: async path => {
        assert.equal(path, '/auth/me');
        h.gets += 1;
        if (gate) await new Promise(resolve => { h.release = resolve; });
        h.stored = renewTo;
        return { data: {} };
      } },
      API_BASE_URL: 'https://api.keystone.test/api/v1', accessToken: async () => h.stored,
    },
    './chat-media.mjs': chatMedia,
    './picked-files': { discardPickedFile: () => undefined },
  });
  return h;
}

test('photos refused together (an expired session) share one renewal, and every one of them then tries the new token', async () => {
  const h = await mediaHarness({ gate: true });
  const tries = Array.from({ length: 6 }, () => h.media.renewMediaToken('old'));
  await until(() => h.release);
  h.release();
  assert.deepEqual(await Promise.all(tries), [true, true, true, true, true, true]);
  assert.equal(h.gets, 1);
  // A photo refused with the new token is not tried again, and Keystone is not asked again straight away.
  assert.equal(await h.media.renewMediaToken('new'), false);
  assert.equal(h.gets, 1);
  // A tile that failed is given another try when the token changes.
  const bubble = await read('components/chat/MessageMedia.tsx');
  assert.match(bubble, /useEffect\(\(\) => \{ setFailed\(false\); setRenewed\(false\); \}, \[token\]\);/);
  assert.match(bubble, /void renewToken\(token\)\.then\(changed => \{ if \(!changed\) setFailed\(true\); \}\)/);
});

test('a document refused with an expired sign-in downloads after one renewal; a second refusal says so', async () => {
  const h = await mediaHarness();
  const file = { mediaId: FILE_A, fileName: 'Quote.pdf', mimeType: 'application/pdf' };
  const saved = await h.media.downloadAttachment(CHAT, MESSAGE, file);
  assert.equal(saved.uri, `file:///cache/ChatFiles/${FILE_A}/Quote.pdf`);
  assert.deepEqual(h.downloads, ['Bearer old', 'Bearer new']);
  assert.equal(h.gets, 1);
  assert.equal(h.files.has(`file:///cache/ChatFiles/${FILE_A}/download.part`), false);

  const broken = await mediaHarness({ accepts: () => false });
  await assert.rejects(broken.media.downloadAttachment(CHAT, MESSAGE, file), /didn’t download/);
  assert.equal(broken.downloads.length, 2);
  // The viewers open with the newest token, and a photo refused in the viewer renews it too.
  const [hook, viewers] = await Promise.all([read('components/chat/useChatMedia.tsx'), read('components/chat/MediaViewers.tsx')]);
  assert.match(hook, /void refresh\(\)\.then\(\(\) => \{ if \(latest\.current\.conversationId === chat\) setViewing\(open\); \}\);/);
  assert.match(viewers, /onError=\{\(\) => \{ if \(!local\) void renewToken\(token\); \}\}/);
});

async function uploadHarness(fetch) {
  const api = {
    post: async path => {
      if (path === '/media/uploads') return { data: { id: FILE_A, state: 'UPLOADING', created: true } };
      return { data: { id: FILE_A, state: 'AVAILABLE' } };
    },
    get: async () => ({ data: { id: FILE_A, state: 'AVAILABLE' } }),
  };
  class MockFile { constructor(uri) { this.uri = uri; this.exists = true; this.size = 4096; } }
  return load('services/chat-upload.ts', {
    'expo-file-system': { File: MockFile },
    'expo/fetch': { fetch },
    './api': { api, API_BASE_URL: 'https://api.keystone.test/api/v1', accessToken: async () => 'access-token' },
    './media-upload-policy': { getMediaUploadPolicy: async () => ({ purposes: { CHAT_ATTACHMENT: { 'image/jpeg': { maxBytes: 5 * MIB } } } }) },
    './chat-media.mjs': chatMedia,
  });
}
const stalled = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('AbortError'))));

test('an upload whose connection silently stopped fails after its time limit (Tap to retry then carries on); a cancelled one just stops', async () => {
  const upload = await uploadHarness(stalled);
  await assert.rejects(upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', putTimeoutMs: 5 }), /stopped responding\. Check your connection and tap to retry/);
  const cancel = new AbortController();
  const going = upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', signal: cancel.signal });
  setTimeout(() => cancel.abort(), 5);
  await assert.rejects(going, /^Error: AbortError$/);
  // A minute, plus a second for every 20 KB, at most ten minutes.
  assert.equal(chatMedia.uploadTimeoutMs(null), 60_000);
  assert.equal(chatMedia.uploadTimeoutMs(5 * MIB), 60_000 + Math.round(5 * MIB / 20));
  assert.equal(chatMedia.uploadTimeoutMs(50 * MIB), 600_000);
});

test('a quick second tap never sends the same photos, videos or place twice', async () => {
  const [preview, picker] = await Promise.all([read('components/chat/MediaPreview.tsx'), read('components/chat/LocationPicker.tsx')]);
  assert.match(preview, /const send = \(\) => \{\n    if \(!files\.length \|\| sentOnce\.current\) return;\n    sentOnce\.current = true;\n    onSend\(files, caption\.trim\(\)\);/);
  assert.match(picker, /if \(!here \|\| sentOnce\.current\) return;\n    sentOnce\.current = true;/);
  assert.match(picker, /if \(!place \|\| sentOnce\.current\) return;\n    sentOnce\.current = true;/);
});

test('a picker opens only once the attach sheet’s window has gone, so iOS never takes it away with the sheet', async () => {
  const hook = await read('components/chat/useChatMedia.tsx');
  assert.match(hook, /const choose = \(choice: AttachChoice\) => \{ chosen\.current = choice; \};/);
  assert.match(hook, /if \(attachOpen \|\| !chosen\.current\) return;[\s\S]*?\}, Platform\.OS === 'ios' \? 350 : 0\);\n    return \(\) => clearTimeout\(timer\);/);
});

test('a media bubble tells the screen reader who sent it, what it carries and whether it was read', async () => {
  const chat = await read('app/conversations/[id].tsx');
  assert.match(chat, /const spoken=`\$\{mine\?'You':sender\}: \$\{said\}\. \$\{bubbleTime\(row\.createdAt\)\}\$\{mark==='read'\?', read':mark==='pending'\?', waiting':''\}`;/);
  assert.match(chat, /\{hasMedia\?<View style=\{styles\.mediaText\} accessible accessibilityLabel=\{spoken\}>\{foot\}<\/View>:foot\}/);
  assert.match(chat, /accessible=\{!hasMedia\} accessibilityLabel=\{hasMedia\?undefined:spoken\}/);
});

test('a caption has one limit: the preview’s box and the send check agree', async () => {
  assert.equal(chatMedia.MAX_CAPTION, 10000);
  const messaging = await load('services/partner-messaging.ts', {
    './api': { api: { post: async () => ({ data: { id: MESSAGE } }) } },
    './chat-media.mjs': chatMedia,
    './provider-readiness.mjs': readiness,
  });
  const retry = '22222222-2222-4222-8222-222222222222';
  await messaging.partnerMessaging.sendAttachments(CHAT, [FILE_A], 'x'.repeat(10000), retry);
  await assert.rejects(messaging.partnerMessaging.sendAttachments(CHAT, [FILE_A], 'x'.repeat(10001), retry), /under 10,000 characters/);
  assert.match(await read('components/chat/MediaPreview.tsx'), /maxLength=\{MAX_CAPTION\}/);
});
