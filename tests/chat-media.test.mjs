import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as chatMedia from '../services/chat-media.mjs';
import * as readiness from '../services/provider-readiness.mjs';
import { previewText } from '../services/chat-view.mjs';

const {
  MEDIA_LOCKED_MESSAGE, accuracyLabel, attachmentPath, directionsUrl, documentProblem, durationLabel, fileSizeLabel, imageProblem, imageResize, jpegName,
  locationLines, locationPayload, mapsSearchUrl, mediaKind, mediaRefusal, mediaSummary, messageMedia, outgoingStatus, pickedDocument, pickedMedia,
  placeFromGeocode, rejectionProblem, safeFileName, tileGrid, uploadProblem, videoProblem,
} = chatMedia;
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const MIB = 1024 * 1024;
const CHAT = '11111111-1111-4111-8111-111111111111';
const RETRY = '22222222-2222-4222-8222-222222222222';
const FILE_A = '33333333-3333-4333-8333-333333333333';
/** Plain copies of values made inside the sandbox (their objects come from another realm). */
const plain = value => JSON.parse(JSON.stringify(value));

/** Loads a TypeScript service the way Metro would, with its imports replaced by the given stand-ins. */
async function load(path, modules) {
  const source = await read(path);
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(js, { module, exports: module.exports, setTimeout, clearTimeout, URL, AbortController, require: name => {
    if (name in modules) return modules[name];
    throw new Error(`Unexpected module ${name}`);
  } });
  return module.exports;
}

test('photos and videos from the picker or camera get a kind, a type and a name; their limits are checked before upload', () => {
  const [photo, video, heic] = pickedMedia([
    { uri: 'file:///cache/ImagePicker/a.jpg', type: 'image', width: 4000, height: 3000, fileSize: 2_000_000, mimeType: 'image/jpeg' },
    { uri: 'file:///cache/ImagePicker/clip.mp4', type: 'video', duration: 45_000, fileSize: 9 * MIB, mimeType: 'video/mp4', fileName: 'clip.mp4' },
    { uri: 'file:///cache/ImagePicker/IMG_1.HEIC', type: 'image' },
    { uri: '' }, null,
  ]);
  assert.equal(photo.kind, 'IMAGE');
  assert.equal(photo.name, 'a.jpg');
  assert.deepEqual([video.kind, video.durationMs, video.size, video.mimeType], ['VIDEO', 45_000, 9 * MIB, 'video/mp4']);
  assert.equal(heic.mimeType, 'image/heic');
  assert.equal(pickedMedia([{ uri: 'file:///x/movie.mov', type: 'video' }])[0].mimeType, 'video/quicktime');
  // Two minutes (with a second of slack for the camera's last frames, as Keystone allows) and 50 MB; MP4 or MOV only.
  assert.equal(videoProblem(video), null);
  assert.equal(videoProblem({ ...video, durationMs: 120_400 }), null);
  assert.equal(videoProblem({ ...video, durationMs: 121_000 }), null);
  assert.match(videoProblem({ ...video, durationMs: 121_001 }), /longer than 2 minutes/);
  assert.match(videoProblem({ ...video, size: 51 * MIB }), /larger than 50 MB/);
  assert.match(videoProblem({ ...video, mimeType: 'video/webm' }), /MP4 or MOV/);
  // Photos: the longer side brought down to 1600 pixels, saved as JPEG, then at most 5 MB.
  assert.deepEqual(imageResize(4000, 3000), { width: 1600 });
  assert.deepEqual(imageResize(3000, 4000), { height: 1600 });
  assert.equal(imageResize(1200, 900), null);
  assert.equal(imageResize(null, null), null);
  assert.equal(jpegName('IMG_2041.HEIC'), 'IMG_2041.jpg');
  assert.equal(imageProblem(5 * MIB), null);
  assert.match(imageProblem(5 * MIB + 1), /larger than 5 MB/);
  // Documents: PDF only, at most 10 MB.
  const pdf = pickedDocument({ uri: 'file:///cache/DocumentPicker/q.pdf', name: 'Quote.pdf', size: 2 * MIB, mimeType: 'application/pdf' });
  assert.equal(documentProblem(pdf), null);
  assert.match(documentProblem({ ...pdf, size: 11 * MIB }), /larger than 10 MB/);
  assert.match(documentProblem({ name: 'notes.docx', mimeType: 'application/msword' }), /Only PDF/);
  assert.equal(mediaKind('application/pdf'), 'DOCUMENT');
  assert.equal(mediaKind('video/quicktime'), 'VIDEO');
  assert.equal(mediaKind('text/plain'), null);
});

test('sizes, lengths and file names read the way people say them', () => {
  assert.equal(fileSizeLabel(820 * 1024), '820 KB');
  assert.equal(fileSizeLabel(2.4 * MIB), '2.4 MB');
  assert.equal(fileSizeLabel(18 * MIB), '18 MB');
  assert.equal(fileSizeLabel(0), '');
  assert.equal(durationLabel(45_000), '0:45');
  assert.equal(durationLabel(120_000), '2:00');
  assert.equal(durationLabel(null), '');
  assert.equal(safeFileName('Quote: May/June'), 'Quote_ May_June.pdf');
  assert.equal(safeFileName('..hidden.pdf'), 'hidden.pdf');
  assert.equal(safeFileName(''), 'document.pdf');
  assert.equal(attachmentPath(CHAT, 'm 1', FILE_A), `/conversations/${CHAT}/messages/m%201/attachments/${FILE_A}`);
});

test('a bubble shows one photo or a 2×2 grid with "+N", documents as cards, and a place', () => {
  const file = (n, mimeType = 'image/jpeg') => ({ mediaId: `m${n}`, fileName: `f${n}`, mimeType, sizeBytes: 1000 });
  const message = { attachments: [file(1), file(2, 'video/mp4'), file(3), file(4), file(5), file(6, 'application/pdf')], location: null };
  const media = messageMedia(message);
  assert.equal(media.visual.length, 5);
  assert.equal(media.documents.length, 1);
  assert.equal(media.any, true);
  // Five photos and videos: four tiles, the fourth covered by "+2" (it and the one not shown).
  assert.deepEqual(tileGrid(media.visual).shown.map(f => f.mediaId), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(tileGrid(media.visual).more, 2);
  assert.equal(tileGrid(media.visual.slice(0, 4)).more, 0);
  assert.equal(mediaSummary(message), '4 photos, Video, Document');
  const place = { latitude: 12.9716, longitude: 77.5946, accuracyMeters: 14, name: null, address: 'MG Road, Bengaluru', kind: 'CURRENT' };
  assert.equal(messageMedia({ attachments: [], location: place }).location, place);
  assert.equal(messageMedia({ location: { latitude: 200, longitude: 0 } }).location, null);
  assert.equal(messageMedia({ body: 'hi' }).any, false);
  assert.equal(mediaSummary({ location: place }), 'Location');
});

test('a place is sent rounded and trimmed as Keystone takes it, and reads as WhatsApp shows it', () => {
  assert.deepEqual(locationPayload({ latitude: 12.97159871, longitude: 77.59456123, accuracyMeters: 14.6, name: '  Cubbon   Park ', address: 'x'.repeat(400), kind: 'PLACE' }), {
    latitude: 12.971599, longitude: 77.594561, accuracyMeters: 15, name: 'Cubbon Park', address: 'x'.repeat(300), kind: 'PLACE',
  });
  assert.deepEqual(locationPayload({ latitude: 1, longitude: 2, kind: 'CURRENT' }), { latitude: 1, longitude: 2, accuracyMeters: null, name: null, address: null, kind: 'CURRENT' });
  assert.equal(locationPayload({ latitude: 1, longitude: 2, accuracyMeters: 500000 }).accuracyMeters, 100000);
  assert.throws(() => locationPayload({ latitude: 91, longitude: 0 }), /no valid map position/);
  assert.throws(() => locationPayload({ latitude: Number.NaN, longitude: 0 }), /no valid map position/);
  assert.equal(accuracyLabel(12.4), 'Accurate to 12 m');
  assert.equal(accuracyLabel(1500), 'Accurate to 1.5 km');
  assert.equal(accuracyLabel(null), '');
  assert.deepEqual(locationLines({ latitude: 1, longitude: 2, accuracyMeters: 8, kind: 'CURRENT' }), { title: 'Current location', detail: 'Accurate to 8 m' });
  assert.deepEqual(locationLines({ latitude: 1, longitude: 2, name: 'Cubbon Park', address: 'Kasturba Road, Bengaluru', kind: 'PLACE' }), { title: 'Cubbon Park', detail: 'Kasturba Road, Bengaluru' });
  assert.deepEqual(locationLines({ latitude: 1.5, longitude: 2.25, name: null, address: null, kind: 'PLACE' }), { title: 'Pinned location', detail: '1.50000, 2.25000' });
  const spot = { latitude: 12.9716, longitude: 77.5946 };
  assert.equal(mapsSearchUrl(spot), 'https://www.google.com/maps/search/?api=1&query=12.9716,77.5946');
  assert.equal(directionsUrl(spot), 'https://www.google.com/maps/dir/?api=1&destination=12.9716,77.5946');
  // The reverse geocoder's house number or street is not a place name.
  assert.deepEqual(placeFromGeocode({ name: '12', streetNumber: '12', street: 'MG Road', district: 'Ashok Nagar', city: 'Bengaluru', region: 'Karnataka', postalCode: '560001' }),
    { name: null, address: '12 MG Road, Ashok Nagar, Bengaluru, Karnataka, 560001' });
  assert.equal(placeFromGeocode({ name: 'UB City', street: 'Vittal Mallya Road', city: 'Bengaluru', formattedAddress: 'UB City, Vittal Mallya Rd, Bengaluru' }).name, 'UB City');
  assert.deepEqual(placeFromGeocode(null), { name: null, address: null });
});

test('the partner app draws no map anywhere: places are cards that open Google Maps', async () => {
  const folder = new URL('../components/chat/', import.meta.url);
  const names = (await readdir(folder)).filter(name => name.endsWith('.tsx'));
  assert.ok(names.includes('MessageMedia.tsx') && !names.includes('ChatMap.tsx'));
  for (const path of [...names.map(name => `components/chat/${name}`), 'services/chat-media.ts', 'services/chat-media.mjs', 'services/chat-media.d.mts'])
    assert.doesNotMatch(await read(path), /react-native-maps|MapView/, path);
  for (const name of ['mapsAvailable', 'regionAround', 'INDIA_REGION']) assert.equal(name in chatMedia, false, name);
  assert.doesNotMatch(await read('components/chat/AttachSheet.tsx'), /on the map/);
});

test('Keystone refusing files or places before the booking is confirmed shows the same words as the paperclip does', () => {
  assert.equal(MEDIA_LOCKED_MESSAGE, 'Photos, videos, documents and location can be shared here once the booking is confirmed.');
  assert.equal(mediaRefusal({ status: 422, reason: 'ATTACHMENT_NOT_PERMITTED' }), MEDIA_LOCKED_MESSAGE);
  assert.equal(mediaRefusal({ status: 422, code: 'LOCATION_NOT_PERMITTED' }), MEDIA_LOCKED_MESSAGE);
  assert.equal(mediaRefusal({ status: 422, reason: 'CONTACT_SHARING_RESTRICTED' }), null);
  assert.equal(uploadProblem(422, 'VIDEO_TOO_LONG'), 'This video is longer than 2 minutes. Choose a shorter one.');
  assert.match(uploadProblem(413), /too large/);
  assert.match(uploadProblem(503), /isn’t reachable right now\. Your file is fine/);
  assert.match(uploadProblem(500), /error 500/);
  // Keystone's rate limit and storage limits, in plain words (never Keystone's developer text).
  assert.equal(uploadProblem(429), 'Too many files sent just now. Try again in a few minutes.');
  assert.equal(uploadProblem(429, 'TOO_MANY_PENDING_UPLOADS'), 'Too many files are still sending. Wait for them to finish, then try again.');
  assert.equal(chatMedia.startProblem({ status: 429, reason: 'TOO_MANY_PENDING_UPLOADS' }), 'Too many files are still sending. Wait for them to finish, then try again.');
  assert.equal(chatMedia.startProblem({ status: 413, reason: 'STORAGE_QUOTA_EXCEEDED' }), 'Your storage for chat files is full. Ask Keystone support for help.');
  assert.equal(chatMedia.startProblem({ status: 503, reason: 'STORAGE_CAPACITY_REACHED' }), 'Keystone can’t take new files right now. Try again later.');
  assert.equal(chatMedia.startProblem({ status: 429, message: 'Too many attempts. Wait a few minutes and try again.' }), 'Too many files sent just now. Try again in a few minutes.');
  assert.equal(chatMedia.startProblem({ status: 413, reason: 'TOO_LARGE' }), null);
  assert.equal(chatMedia.startProblem({ status: 400, reason: 'constructor' }), null);
  // A message whose files Keystone would not attach: uploaded again under new keys, or their check waited for again.
  assert.equal(chatMedia.attachRetry({ status: 409, reason: 'MEDIA_EXPIRED' }).retry, 'restart');
  assert.equal(chatMedia.attachRetry({ status: 409, reason: 'MEDIA_NOT_READY' }).retry, 'recheck');
  assert.equal(chatMedia.attachRetry({ status: 409, reason: 'MEDIA_ALREADY_ATTACHED' }), null);
  assert.equal(chatMedia.attachRetry({ status: 409, code: 'CONFLICT' }), null);
  assert.match(rejectionProblem('MALWARE_DETECTED'), /security check/);
  assert.match(rejectionProblem(undefined), /did not accept/);
  assert.equal(outgoingStatus({ state: 'uploading', progress: { done: 1, total: 3 } }), 'Uploading 2 of 3…');
  assert.equal(outgoingStatus({ state: 'uploading', progress: { done: 0, total: 1 }, files: [{ kind: 'VIDEO' }] }), 'Uploading video…');
  assert.equal(outgoingStatus({ state: 'sending' }), 'Sending…');
  assert.equal(outgoingStatus({ state: 'failed', error: 'No connection.' }), 'No connection.');
});

test('the chat list says what a message without text carries', () => {
  const me = 'me';
  assert.equal(previewText({ lastMessage: { body: '', senderId: 'her', media: 'IMAGE' } }, me), '📷 Photo');
  assert.equal(previewText({ lastMessage: { body: '', senderId: me, media: 'VIDEO' } }, me), 'You: 🎥 Video');
  assert.equal(previewText({ lastMessage: { body: null, senderId: 'her', media: 'DOCUMENT' } }, me), '📄 Document');
  assert.equal(previewText({ lastMessage: { body: '', senderId: 'her', media: 'LOCATION' } }, me), '📍 Location');
  // A caption is the preview; a removed message still says so.
  assert.equal(previewText({ lastMessage: { body: 'The stage', senderId: 'her', media: 'IMAGE' } }, me), 'The stage');
  assert.equal(previewText({ lastMessage: { body: null, senderId: 'her', media: null } }, me), 'Message unavailable');
});

async function uploadHarness(options = {}) {
  const calls = [];
  const states = [...(options.states ?? ['QUARANTINED'])];
  const api = {
    post: async (path, body) => {
      calls.push(['POST', path, body]);
      if (path === '/media/uploads' && options.startError) throw options.startError;
      if (path === '/media/uploads') return { data: { id: FILE_A, state: options.initState ?? 'UPLOADING', created: true } };
      if (path.endsWith('/scan')) return { data: { id: FILE_A, state: 'AVAILABLE' } };
      throw new Error(`Unexpected POST ${path}`);
    },
    get: async path => {
      calls.push(['GET', path]);
      const state = states.length ? states.shift() : 'AVAILABLE';
      return { data: { id: FILE_A, state: typeof state === 'string' ? state : state.state, stateReason: state?.stateReason ?? null } };
    },
  };
  const policy = { version: 1, purposes: { CHAT_ATTACHMENT: { 'image/jpeg': { maxBytes: 5 * MIB }, 'application/pdf': { maxBytes: 10 * MIB }, ...(options.videos === false ? {} : { 'video/mp4': { maxBytes: 50 * MIB } }) } } };
  class MockFile { constructor(uri) { this.uri = uri; this.exists = options.exists ?? true; this.size = options.size ?? 4096; } }
  const upload = await load('services/chat-upload.ts', {
    'expo-file-system': { File: MockFile },
    'expo/fetch': { fetch: async (url, init) => { calls.push(['PUT', url, init.headers]); return options.put ?? { ok: true, status: 200, json: async () => ({}) }; } },
    './api': { api, API_BASE_URL: 'https://api.keystone.test/api/v1', accessToken: async () => 'access-token' },
    './media-upload-policy': { getMediaUploadPolicy: async () => policy },
    './chat-media.mjs': chatMedia,
  });
  return { upload, calls };
}
const photo = { uri: 'file:///cache/ImageManipulator/a.jpg', name: 'a.jpg', size: 999, mimeType: 'image/jpeg', kind: 'IMAGE' };
const fast = { sleep: async () => undefined };

test('a chat file is uploaded for the chat, sent with the sign-in token, scanned, and only then attached', async () => {
  const { upload, calls } = await uploadHarness();
  const ids = [];
  const mediaId = await upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', onMediaId: id => ids.push(id), ...fast });
  assert.equal(mediaId, FILE_A);
  assert.deepEqual(ids, [FILE_A]);
  assert.deepEqual(calls.map(([method, path]) => `${method} ${path}`), [
    'POST /media/uploads', `PUT https://api.keystone.test/api/v1/media/${FILE_A}/content`, `GET /media/${FILE_A}/status`, `POST /media/${FILE_A}/scan`,
  ]);
  // The exact fields of InitiateUploadDto: the size is the copy's size on disk, not what the picker said.
  assert.deepEqual(plain(calls[0][2]), { context: 'CHAT_ATTACHMENT', contextId: CHAT, fileName: 'a.jpg', contentType: 'image/jpeg', sizeBytes: 4096, clientUploadId: 'chat-abc12345' });
  assert.equal(calls[1][2].Authorization, 'Bearer access-token');
  assert.equal(calls[1][2]['Content-Type'], 'application/octet-stream');
});

test('Try again carries on from the stored upload instead of sending the file again', async () => {
  const { upload, calls } = await uploadHarness({ states: ['SCANNING', 'SCANNING', 'AVAILABLE'] });
  assert.equal(await upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', mediaId: FILE_A, ...fast }), FILE_A);
  assert.ok(!calls.some(([method, path]) => method === 'PUT' || path === '/media/uploads'));
});

test('a refused video says why, and a video is not offered when Keystone does not take videos in chats', async () => {
  const video = { uri: 'file:///cache/ImagePicker/v.mp4', name: 'v.mp4', size: 9 * MIB, mimeType: 'video/mp4', kind: 'VIDEO' };
  const long = await uploadHarness({ put: { ok: false, status: 422, json: async () => ({ code: 'MEDIA_REJECTED', reason: 'VIDEO_TOO_LONG' }) } });
  await assert.rejects(long.upload.uploadChatFile(CHAT, video, { uploadKey: 'chat-abc12345', ...fast }), /longer than 2 minutes/);
  const off = await uploadHarness({ videos: false });
  await assert.rejects(off.upload.uploadChatFile(CHAT, video, { uploadKey: 'chat-abc12345', ...fast }), /isn’t taking videos in chats yet/);
  assert.equal(off.calls.length, 0);
  const rejected = await uploadHarness({ states: [{ state: 'REJECTED', stateReason: 'VIDEO_TOO_LONG' }] });
  await assert.rejects(rejected.upload.uploadChatFile(CHAT, video, { uploadKey: 'chat-abc12345', mediaId: FILE_A, ...fast }), /longer than 2 minutes/);
  const gone = await uploadHarness({ exists: false });
  await assert.rejects(gone.upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', ...fast }), /no longer on this phone/);
  const storage = await uploadHarness({ put: { ok: false, status: 503, json: async () => null } });
  await assert.rejects(storage.upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', ...fast }), /Your file is fine/);
});

test('Try again starts afresh, under a new upload key, an upload whose bytes arrived different from the file or that ran out of time', async () => {
  for (const stateReason of ['SIZE_MISMATCH', 'CHECKSUM_MISMATCH', 'UPLOAD_EXPIRED']) {
    const { upload, calls } = await uploadHarness({ states: [{ state: 'REJECTED', stateReason }, 'AVAILABLE'] });
    assert.equal(await upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', mediaId: FILE_A, ...fast }), FILE_A);
    const start = calls.find(([method, path]) => method === 'POST' && path === '/media/uploads');
    assert.ok(start, stateReason);
    assert.match(start[2].clientUploadId, /^chat-abc12345-[0-9a-z]+$/);
    assert.ok(calls.some(([method]) => method === 'PUT'));
  }
  // A file Keystone refused for what it is is not sent again.
  const refused = await uploadHarness({ states: [{ state: 'REJECTED', stateReason: 'MALWARE_DETECTED' }] });
  await assert.rejects(refused.upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', mediaId: FILE_A, ...fast }), /security check/);
  assert.ok(!refused.calls.some(([method, path]) => method === 'PUT' || path === '/media/uploads'));
});

test('Keystone’s storage limits and its rate limit on uploads are said in plain words', async () => {
  const limits = [
    [{ status: 413, reason: 'STORAGE_QUOTA_EXCEEDED', message: 'Your storage allowance is full. (GET /media/quota shows what you hold.)' }, /^Error: Your storage for chat files is full\. Ask Keystone support for help\.$/],
    [{ status: 429, reason: 'TOO_MANY_PENDING_UPLOADS', message: 'Finish or cancel some of your open uploads before starting another.' }, /^Error: Too many files are still sending\./],
    [{ status: 503, reason: 'STORAGE_CAPACITY_REACHED', message: 'Uploads are paused while storage capacity is reviewed.' }, /^Error: Keystone can’t take new files right now\. Try again later\.$/],
    [{ status: 429, message: 'Too many attempts. Wait a few minutes and try again.' }, /^Error: Too many files sent just now\. Try again in a few minutes\.$/],
  ];
  for (const [fields, said] of limits) {
    const { upload } = await uploadHarness({ startError: Object.assign(new Error(fields.message), fields) });
    await assert.rejects(upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', ...fast }), said);
  }
  // Any other refusal keeps Keystone's own words (and its reason).
  const other = Object.assign(new Error('Something else.'), { status: 400, reason: 'TYPE_NOT_ALLOWED_HERE' });
  const { upload } = await uploadHarness({ startError: other });
  await assert.rejects(upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', ...fast }), error => error === other);
  // The bytes refused by the rate limit say so too.
  const throttled = await uploadHarness({ put: { ok: false, status: 429, json: async () => ({ message: 'ThrottlerException: Too Many Requests' }) } });
  await assert.rejects(throttled.upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', ...fast }), /Too many files sent just now/);
});

test('a video is declared as what its bytes say (bytes 8–11), as Keystone reads them', async () => {
  const header = (type, brand) => Uint8Array.from(`\0\0\0\x18${type}${brand}`, c => c.charCodeAt(0));
  assert.equal(chatMedia.videoTypeFromHeader(header('ftyp', 'qt  ')), 'video/quicktime');
  assert.equal(chatMedia.videoTypeFromHeader(header('ftyp', 'isom')), 'video/mp4');
  assert.equal(chatMedia.videoTypeFromHeader(header('ftyp', 'mp42')), 'video/mp4');
  assert.equal(chatMedia.videoTypeFromHeader(header('moov', 'qt  ')), null);
  assert.equal(chatMedia.videoTypeFromHeader(header('ftyp', 'qt').slice(0, 10)), null);
  assert.equal(chatMedia.videoTypeFromHeader(null), null);
  // Made ready to send, a video's first 12 bytes are read (nothing more); the picker's type is kept when they cannot be read.
  const heads = new Map([['file:///v/re-saved.mp4', header('ftyp', 'qt  ')], ['file:///v/clip.mov', header('ftyp', 'isom')]]);
  const opened = [];
  class MockFile {
    constructor(uri) { this.uri = uri; }
    open(mode) {
      if (!heads.has(this.uri)) throw new Error('missing');
      opened.push(mode);
      const bytes = heads.get(this.uri);
      return { readBytes: async length => { opened.push(length); return bytes.slice(0, length); }, close: () => { opened.push('closed'); } };
    }
  }
  const media = await load('services/chat-media.ts', {
    'expo-document-picker': {}, 'expo-image-picker': {},
    'expo-file-system': { File: MockFile, Directory: class {}, Paths: {}, FileMode: { ReadOnly: 'r' } },
    react: { useCallback: fn => fn, useEffect: () => undefined, useState: value => [value, () => undefined] },
    'react-native': { Alert: {}, Linking: {}, PermissionsAndroid: {}, Platform: { OS: 'android' } },
    './api': { api: {}, API_BASE_URL: 'https://api.keystone.test/api/v1', accessToken: async () => null },
    './chat-media.mjs': chatMedia,
    './picked-files': { discardPickedFile: () => undefined },
  });
  const video = (uri, mimeType) => ({ uri, name: uri.split('/').pop(), size: 9 * MIB, mimeType, kind: 'VIDEO' });
  assert.equal((await media.prepareForUpload(video('file:///v/re-saved.mp4', 'video/mp4'))).mimeType, 'video/quicktime');
  assert.equal((await media.prepareForUpload(video('file:///v/clip.mov', 'video/quicktime'))).mimeType, 'video/mp4');
  assert.deepEqual(opened, ['r', 12, 'closed', 'r', 12, 'closed']);
  const unread = video('file:///v/gone.mp4', 'video/mp4');
  assert.equal(await media.prepareForUpload(unread), unread);
});

test('a scan that runs long tells the partner to try again later, without uploading again', async () => {
  const { upload } = await uploadHarness({ initState: 'UPLOADING', states: Array(20).fill('SCANNING') });
  await assert.rejects(upload.uploadChatFile(CHAT, photo, { uploadKey: 'chat-abc12345', delays: [1, 1], ...fast }), /still checking this file/);
});

test('files and places are sent as one message with a retry key, the caption as its text', async () => {
  const posts = [];
  const messaging = await load('services/partner-messaging.ts', {
    './api': { api: { post: async (path, body) => { posts.push([path, body]); return { data: { id: FILE_A } }; } } },
    './provider-readiness.mjs': readiness,
    './chat-media.mjs': chatMedia,
  });
  await messaging.partnerMessaging.sendAttachments(CHAT, [FILE_A], '  The stage  ', RETRY);
  await messaging.partnerMessaging.sendAttachments(CHAT, [FILE_A], '', RETRY);
  const place = locationPayload({ latitude: 12.97, longitude: 77.59, accuracyMeters: 10, kind: 'CURRENT' });
  await messaging.partnerMessaging.sendLocation(CHAT, place, RETRY);
  assert.deepEqual(plain(posts), [
    [`/conversations/${CHAT}/messages`, { body: 'The stage', clientMessageId: RETRY, attachments: [{ mediaId: FILE_A }] }],
    [`/conversations/${CHAT}/messages`, { body: '', clientMessageId: RETRY, attachments: [{ mediaId: FILE_A }] }],
    [`/conversations/${CHAT}/messages`, { body: '', clientMessageId: RETRY, location: place }],
  ]);
  await assert.rejects(messaging.partnerMessaging.sendAttachments(CHAT, [], '', RETRY), /between one and five/);
  await assert.rejects(messaging.partnerMessaging.sendAttachments(CHAT, Array(6).fill(FILE_A), '', RETRY), /between one and five/);
});

test('the composer has WhatsApp’s paperclip and, while empty, its camera inside the box; locked chats explain instead', async () => {
  const [chat, hook, sheet, outgoing] = await Promise.all([read('app/conversations/[id].tsx'), read('components/chat/useChatMedia.tsx'), read('components/chat/AttachSheet.tsx'), read('services/chat-outgoing.ts')]);
  const pill = chat.slice(chat.indexOf('<View style={[styles.inputPill'), chat.indexOf('accessibilityLabel="Send message"'));
  assert.match(pill, /<TextInput accessibilityLabel="Message"[\s\S]*<Icon name="clip"[\s\S]*\{!draft\?<Pressable onPress=\{media\.openCamera\}[\s\S]*<Icon name="camera"/);
  assert.match(pill, /<\/View>\s*<Pressable accessibilityRole="button" $/);
  assert.match(chat, /locked:conversation\?\.contactSharing!=='UNLOCKED'/);
  assert.match(hook, /if \(locked\) \{ Alert\.alert\(MEDIA_LOCKED_TITLE, MEDIA_LOCKED_MESSAGE\); return false; \}/);
  // Refused by Keystone (422 ATTACHMENT_NOT_PERMITTED / LOCATION_NOT_PERMITTED): the same words.
  assert.match(outgoing, /const refusal = mediaRefusal\(cause\)[\s\S]*Alert\.alert\(MEDIA_LOCKED_TITLE, refusal!\)/);
  for (const [label, icon] of [['Document', 'doc'], ['Camera', 'camera'], ['Gallery', 'image'], ['Location', 'location']])
    assert.match(sheet, new RegExp(`label: '${label}', icon: '${icon}', color: '#[0-9A-F]{6}'`));
  assert.match(sheet, /<BottomSheet closeLabel="Close the attach menu"/);
  assert.match(sheet, /dismiss\(\(\) => onChoose\(tile\.key\)\)/);
});

test('pickers, the camera and permissions are as agreed: asked at the moment of use, with Settings offered when declined', async () => {
  const media = await read('services/chat-media.ts');
  assert.match(media, /launchImageLibraryAsync\(\{\s*mediaTypes: \['images', 'videos'\], allowsMultipleSelection: true, selectionLimit: Math\.max\(1, Math\.min\(limit, MAX_ATTACHMENTS\)\)/);
  assert.match(media, /launchCameraAsync\(\{\s*mediaTypes: \['images', 'videos'\], videoMaxDuration: MAX_VIDEO_SECONDS, quality: IMAGE_QUALITY/);
  assert.match(media, /requestCameraPermissionsAsync\(\)[\s\S]*offerSettings\('Camera access is off'/);
  assert.match(media, /PermissionsAndroid\.PERMISSIONS\.RECORD_AUDIO/);
  assert.match(media, /getDocumentAsync\(\{ type: 'application\/pdf', copyToCacheDirectory: true, multiple: false \}\)/);
  assert.match(media, /\{ text: 'Open Settings', onPress: \(\) => \{ void Linking\.openSettings\(\); \} \}/);
  // Photos: resized and saved as JPEG at 0.8 before upload.
  assert.match(media, /const resize = imageResize\(image\.width, image\.height\);\s*if \(resize\) \{ const smaller = await render\(ImageManipulator\.manipulate\(image\)\.resize\(resize\)\)/);
  assert.match(media, /saveAsync\(\{ compress: IMAGE_QUALITY, format: SaveFormat\.JPEG \}\)/);
  assert.equal(chatMedia.IMAGE_QUALITY, 0.8);
  assert.equal(chatMedia.IMAGE_LONG_EDGE, 1600);
  // Documents open from the cache with the sign-in header: Android's viewer through a content URI, iOS through the share sheet.
  assert.match(media, /File\.downloadFileAsync\(attachmentUrl\(conversationId, messageId, file\.mediaId\), part, \{ headers: \{ Authorization: `Bearer \$\{token\}` \}/);
  assert.match(media, /startActivityAsync\('android\.intent\.action\.VIEW', \{ data: saved\.contentUri, type: 'application\/pdf', flags: 1 \}\)/);
  assert.match(media, /shareAsync\(saved\.uri, \{ mimeType: 'application\/pdf', UTI: 'com\.adobe\.pdf' \}\)/);
  // Everything picked, made or downloaded for a chat is deleted when the session ends.
  assert.match(await read('services/picked-files.ts'), /const PICKER_FOLDERS = \['DocumentPicker', 'ImagePicker', 'ImageManipulator', 'ChatFiles'\];/);
});

test('photos and videos are read through the chat’s own authenticated route; a video plays with native controls', async () => {
  const [bubble, viewers, video, preview] = await Promise.all(['components/chat/MessageMedia.tsx', 'components/chat/MediaViewers.tsx', 'components/chat/ChatVideo.tsx', 'components/chat/MediaPreview.tsx'].map(read));
  assert.match(bubble, /\{ uri: attachmentUrl\(conversationId, messageId, mediaId\), headers: \{ Authorization: `Bearer \$\{token\}` \}, cacheKey: mediaId \}/);
  // Chat photos are kept in memory only: Keystone checks every read, so none is shown from a copy on disk after it would refuse it.
  assert.match(bubble, /cachePolicy="memory"/);
  assert.match(viewers, /cachePolicy="memory"/);
  assert.doesNotMatch(`${bubble}${viewers}`, /memory-disk/);
  assert.match(bubble, /\+\{more\}/);
  assert.match(bubble, /accessibilityLabel="Tap to retry"/);
  assert.match(bubble, /accessibilityLabel="Remove this message"/);
  assert.match(viewers, /horizontal pagingEnabled/);
  assert.match(viewers, /headers: token \? \{ Authorization: `Bearer \$\{token\}` \} : undefined/);
  // A place opens Google Maps straight from its card: the place itself, or directions to it.
  assert.match(bubble, /accessibilityLabel="Open in Google Maps"/);
  assert.match(bubble, /accessibilityLabel="Directions"/);
  assert.match(bubble, /onPress=\{\(\) => \{ if \(enabled\) openInMaps\(mapsSearchUrl\(place\)\); \}\}/);
  assert.match(bubble, /onPress=\{\(\) => openInMaps\(directionsUrl\(place\)\)\}/);
  assert.match(bubble, /Linking\.openURL\(url\)\.catch\(\(\) => Alert\.alert\('That didn’t open', 'Please try again\.'\)\)/);
  assert.doesNotMatch(viewers, /LocationViewer/);
  assert.match(video, /useVideoPlayer\(source,/);
  assert.match(video, /<VideoView player=\{player\} style=\{style \?\? styles\.fill\} nativeControls/);
  // The preview: a caption box, one Send for everything chosen, and the keyboard never covers the caption.
  assert.match(preview, /placeholder="Add a caption…"/);
  assert.match(preview, /<KeyboardAvoidingView behavior=\{keyboardBehavior\('modal'\)\}/);
  assert.match(preview, /accessibilityLabel=\{files\.length > 1 \? `Send \$\{files\.length\} items` : 'Send'\}/);
});

test('a place is current or searched for, never live, and picked without a map', async () => {
  const picker = await read('components/chat/LocationPicker.tsx');
  assert.match(picker, /Location\.requestForegroundPermissionsAsync\(\)/);
  assert.match(picker, /Location\.reverseGeocodeAsync/);
  assert.match(picker, /Location\.geocodeAsync\(text\)/);
  assert.match(picker, /title="Send your current location"/);
  assert.match(picker, /title="Send this place"/);
  assert.match(picker, /kind: 'CURRENT'/);
  assert.match(picker, /kind: 'PLACE'/);
  assert.doesNotMatch(picker, /watchPositionAsync|startLocationUpdatesAsync|requestBackgroundPermissionsAsync/);
  assert.match(picker, /<KeyboardAvoidingView behavior=\{keyboardBehavior\('modal'\)\}/);
  assert.match(picker, /'Search for a place above'/);
  assert.doesNotMatch(picker, /PickerMap|MAPS_AVAILABLE|moveTo|INDIA_REGION/);
});

test('the chat screen draws media in the bubble and sends files through the media flow, keeping its hooks above the early returns', async () => {
  const chat = await read('app/conversations/[id].tsx');
  const early = chat.indexOf('if(loading&&!conversation&&!summary)return');
  assert.ok(chat.indexOf('const media=useChatMedia(') > 0 && chat.indexOf('const media=useChatMedia(') < early);
  assert.ok(chat.indexOf('const shown=useMemo<ShownMessage[]>(') < early);
  assert.match(chat, /const rows=useMemo\(\(\)=>chatRows\(shown\),\[shown\]\);/);
  assert.match(chat, /<MessageMedia message=\{row\} conversationId=\{id\}/);
  assert.match(chat, /<ChatMediaModals media=\{media\} conversationId=\{id\} title=\{title\}\/>/);
  // A message that came back live is not shown twice while its upload is finishing.
  assert.match(chat, /const arrived=new Set\(items\.map\(m=>m\.clientMessageId\)\.filter\(Boolean\)\);/);
});
