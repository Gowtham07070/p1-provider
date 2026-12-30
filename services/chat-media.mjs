/**
 * Photos, videos, documents and places in a chat, WhatsApp style: what may be sent and the checks made before anything is uploaded,
 * how a message's files and place read, and the links that open a place in Google Maps (the app draws no map itself). Kept free of React Native so it can be unit
 * tested; services/chat-media.ts and services/chat-upload.ts do the phone and network parts.
 */

const MIB = 1024 * 1024;
/** One message carries at most this many files (Keystone's own limit). */
export const MAX_ATTACHMENTS = 5;
/** Videos: at most two minutes and 50 MB. Keystone checks both again. */
export const MAX_VIDEO_SECONDS = 120;
export const MAX_VIDEO_BYTES = 50 * MIB;
/** Photos are made at most this long on their longer side, as JPEG at this quality, before they are sent; then at most 5 MB. */
export const IMAGE_LONG_EDGE = 1600;
export const IMAGE_QUALITY = 0.8;
export const MAX_IMAGE_BYTES = 5 * MIB;
/** Documents: PDF only, at most 10 MB. */
export const MAX_DOCUMENT_BYTES = 10 * MIB;
/** A caption under photos or videos (the message's text): as long as any message (Keystone's limit). */
export const MAX_CAPTION = 10000;
/** The waits between status checks while Keystone scans a chat file: about a minute in all (a video takes longer than a photo). */
export const CHAT_SCAN_DELAYS_MS = Object.freeze([1000, 1500, 2000, 3000, 5000, 8000, 13000, 21000]);

/**
 * How long sending a file's bytes may take before it counts as stalled (a connection that silently stopped, e.g. on a switch from Wi-Fi
 * to mobile data): a minute, plus a second for every 20 KB, at most ten minutes. It then fails, and Tap to retry carries on from there.
 */
export function uploadTimeoutMs(bytes) {
  const size = count(bytes) ?? 0;
  return Math.min(600_000, Math.round(60_000 + size / 20));
}

/** Said when a chat does not take files or places yet: when the paperclip or camera is tapped, and when Keystone refuses one. */
export const MEDIA_LOCKED_TITLE = 'Not available yet';
export const MEDIA_LOCKED_MESSAGE = 'Photos, videos, documents and location can be shared here once the booking is confirmed.';
const LOCKED_REASONS = new Set(['ATTACHMENT_NOT_PERMITTED', 'LOCATION_NOT_PERMITTED']);

const IMAGE_TYPES = Object.freeze({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif' });
const VIDEO_TYPES = Object.freeze({ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', qt: 'video/quicktime' });
const SENDABLE_VIDEO = new Set(['video/mp4', 'video/quicktime']);

const text = value => (typeof value === 'string' ? value.trim() : '');
const lower = value => text(value).toLowerCase();
const extension = name => { const n = text(name); const dot = n.lastIndexOf('.'); return dot > 0 ? n.slice(dot + 1).toLowerCase() : ''; };
const count = value => (Number.isFinite(Number(value)) && Number(value) >= 0 && value !== null && value !== '' ? Number(value) : null);
function lastSegment(uri) {
  const raw = String(uri ?? '').split(/[?#]/)[0].split('/').pop() || '';
  try { return decodeURIComponent(raw); } catch { return raw; }
}

/** What a file is, from its type: IMAGE, VIDEO, DOCUMENT (a PDF), or null. */
export function mediaKind(mimeType) {
  const type = lower(mimeType);
  if (type.startsWith('image/')) return 'IMAGE';
  if (type.startsWith('video/')) return 'VIDEO';
  if (type === 'application/pdf') return 'DOCUMENT';
  return null;
}

/**
 * Files from the photo picker or the camera, as the chat sends them: photos and videos, each with a name, a type, its size, its pixel size
 * and (videos) its length in milliseconds, as the picker reports them.
 */
export function pickedMedia(assets) {
  const out = [];
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || typeof asset.uri !== 'string' || !asset.uri) continue;
    const fromPath = lastSegment(asset.uri);
    const reported = lower(asset.mimeType);
    const video = asset.type === 'video' || reported.startsWith('video/') || (!asset.type && !reported && !!VIDEO_TYPES[extension(fromPath)]);
    const name = text(asset.fileName) || fromPath || (video ? 'video.mp4' : 'photo.jpg');
    const ext = extension(name) || extension(fromPath);
    // A photo is always made into a JPEG before it is sent, so its reported type only has to be some image; a video goes as it is.
    const mimeType = reported || (video ? VIDEO_TYPES[ext] ?? '' : IMAGE_TYPES[ext] ?? 'image/jpeg');
    out.push({
      uri: asset.uri, name, size: count(asset.fileSize), mimeType, kind: video ? 'VIDEO' : 'IMAGE',
      width: count(asset.width), height: count(asset.height), durationMs: video ? count(asset.duration) : null,
    });
  }
  return out;
}

/** The PDF from the document picker, or null when nothing usable was picked. */
export function pickedDocument(asset) {
  if (!asset || typeof asset.uri !== 'string' || !asset.uri) return null;
  const name = text(asset.name) || lastSegment(asset.uri) || 'document.pdf';
  return { uri: asset.uri, name, size: count(asset.size), mimeType: lower(asset.mimeType) || (extension(name) === 'pdf' ? 'application/pdf' : ''), kind: 'DOCUMENT' };
}

/** Why a picked video cannot be sent (its format, length or size), or null. A video whose length is not reported is checked by Keystone. */
export function videoProblem(file) {
  if (!SENDABLE_VIDEO.has(lower(file?.mimeType))) return 'This video can’t be sent. Choose an MP4 or MOV video.';
  const ms = count(file?.durationMs);
  // A second of slack, as Keystone allows: a camera told to stop at two minutes often records a few frames more.
  if (ms !== null && ms > (MAX_VIDEO_SECONDS + 1) * 1000) return 'This video is longer than 2 minutes. Choose a shorter one.';
  const size = count(file?.size);
  if (size !== null && size > MAX_VIDEO_BYTES) return 'This video is larger than 50 MB. Choose a shorter one.';
  return null;
}

/**
 * A video's type from its first 12 bytes, decided the way Keystone decides it (it refuses a declared type that differs): a file with
 * `ftyp` at bytes 4–7 is video/quicktime when its brand at bytes 8–11 is "qt  ", otherwise video/mp4. Null when the bytes say neither.
 */
export function videoTypeFromHeader(bytes) {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length < 12) return null;
  const ascii = (start, end) => { let out = ''; for (let i = start; i < end; i += 1) out += String.fromCharCode(Number(bytes[i]) & 0xff); return out; };
  if (ascii(4, 8) !== 'ftyp') return null;
  return ascii(8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
}

/** Why a picked document cannot be sent, or null. */
export function documentProblem(file) {
  const pdf = lower(file?.mimeType) === 'application/pdf' || (!lower(file?.mimeType) && extension(file?.name) === 'pdf');
  if (!pdf) return 'Only PDF documents can be sent in chats.';
  const size = count(file?.size);
  if (size !== null && size > MAX_DOCUMENT_BYTES) return 'This PDF is larger than 10 MB. Choose a smaller one.';
  return null;
}

/** Why a photo made ready for sending is still too big, or null. */
export function imageProblem(size) {
  const bytes = count(size);
  return bytes !== null && bytes > MAX_IMAGE_BYTES ? 'This photo is larger than 5 MB even after resizing. Choose another photo.' : null;
}

/** The resize that brings a photo's longer side down to 1600 pixels, or null when it is small enough already (or its size is unknown). */
export function imageResize(width, height) {
  const w = Number(width), h = Number(height);
  if (!(w > 0) || !(h > 0) || Math.max(w, h) <= IMAGE_LONG_EDGE) return null;
  return w >= h ? { width: IMAGE_LONG_EDGE } : { height: IMAGE_LONG_EDGE };
}

/** A photo's name once it is a JPEG: "IMG_2041.HEIC" → "IMG_2041.jpg". */
export function jpegName(name) {
  const base = text(name).replace(/\.[^.\/]*$/, '') || 'photo';
  return `${base.slice(0, 200)}.jpg`;
}

/** A file's size as people read it: "820 KB", "2.4 MB", "18 MB". Empty when unknown. */
export function fileSizeLabel(bytes) {
  const n = count(bytes);
  if (!n) return '';
  if (n < MIB) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / MIB;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A video's length: "0:45", "2:00". Empty when unknown. */
export function durationLabel(ms) {
  const n = count(ms);
  if (n === null) return '';
  const seconds = Math.round(n / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Where a message's file is read from, under the chat's own authorization (relative to the API address). */
export function attachmentPath(conversationId, messageId, mediaId) {
  const seg = value => encodeURIComponent(String(value));
  return `/conversations/${seg(conversationId)}/messages/${seg(messageId)}/attachments/${seg(mediaId)}`;
}

/** A file name safe to save a downloaded document under on the phone: "Quote: May/June.pdf" → "Quote_ May_June.pdf". */
export function safeFileName(name, fallback = 'document.pdf') {
  const cleaned = text(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').slice(0, 120);
  if (!cleaned) return fallback;
  return extension(cleaned) === 'pdf' ? cleaned : `${cleaned}.pdf`;
}

export function validCoordinates(latitude, longitude) {
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

/** A message's place, if it has a usable one. */
export function messageLocation(message) {
  const place = message?.location;
  return place && typeof place === 'object' && validCoordinates(place.latitude, place.longitude) ? place : null;
}

/**
 * What a message shows besides its text: its photos and videos (shown together as tiles), its documents and its place. `any` is
 * whether there is anything at all.
 */
export function messageMedia(message) {
  const visual = [], documents = [];
  for (const file of Array.isArray(message?.attachments) ? message.attachments : []) {
    if (!file || typeof file.mediaId !== 'string' || !file.mediaId) continue;
    const kind = mediaKind(file.mimeType);
    if (kind === 'IMAGE' || kind === 'VIDEO') visual.push({ ...file, kind });
    else documents.push({ ...file, kind: 'DOCUMENT' });
  }
  const location = messageLocation(message);
  return { visual, documents, location, any: visual.length + documents.length > 0 || location !== null };
}

/** The tiles of a bubble: one, or a 2×2 grid; past four, the fourth tile is covered by "+N" (how many are not seen). */
export function tileGrid(visual) {
  const list = Array.isArray(visual) ? visual : [];
  const shown = list.slice(0, 4);
  return { shown, more: list.length > 4 ? list.length - 3 : 0 };
}

/** What a message's media is, in words, for the screen reader: "Photo", "3 photos, Video", "Document", "Location". */
export function mediaSummary(message) {
  const { visual, documents, location } = messageMedia(message);
  const photos = visual.filter(file => file.kind === 'IMAGE').length, videos = visual.length - photos;
  const parts = [];
  if (photos) parts.push(photos === 1 ? 'Photo' : `${photos} photos`);
  if (videos) parts.push(videos === 1 ? 'Video' : `${videos} videos`);
  if (documents.length) parts.push(documents.length === 1 ? 'Document' : `${documents.length} documents`);
  if (location) parts.push('Location');
  return parts.join(', ');
}

const round6 = value => Math.round(value * 1e6) / 1e6;
const clip = (value, max) => { const t = text(value).replace(/\s+/g, ' '); return t ? t.slice(0, max) : null; };

/**
 * A place as Keystone takes it: coordinates rounded to six decimals (about 10 cm), the accuracy in whole metres (or null), a name of at
 * most 120 and an address of at most 300 characters (or null), and whether it is where the partner is or a place they picked.
 */
export function locationPayload(input) {
  const latitude = Number(input?.latitude), longitude = Number(input?.longitude);
  if (!validCoordinates(latitude, longitude)) throw new Error('This place has no valid map position. Choose it again.');
  const accuracy = input?.accuracyMeters == null ? NaN : Number(input.accuracyMeters);
  return {
    latitude: round6(latitude), longitude: round6(longitude),
    accuracyMeters: Number.isFinite(accuracy) && accuracy >= 0 ? Math.min(Math.round(accuracy), 100000) : null,
    name: clip(input?.name, 120), address: clip(input?.address, 300),
    kind: input?.kind === 'CURRENT' ? 'CURRENT' : 'PLACE',
  };
}

/** "Accurate to 12 m", "Accurate to 1.5 km"; empty when unknown. */
export function accuracyLabel(meters) {
  const n = meters == null ? NaN : Number(meters);
  if (!Number.isFinite(n) || n < 0) return '';
  return n >= 1000 ? `Accurate to ${(n / 1000).toFixed(1)} km` : `Accurate to ${Math.max(1, Math.round(n))} m`;
}

export function coordinateLabel(place) {
  return validCoordinates(place?.latitude, place?.longitude) ? `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}` : '';
}

/** A place's two lines: "Current location" and its accuracy, or the place's name and address. */
export function locationLines(place) {
  if (!place) return { title: '', detail: '' };
  if (place.kind === 'CURRENT') return { title: 'Current location', detail: accuracyLabel(place.accuracyMeters) || text(place.address) };
  const name = text(place.name), address = text(place.address);
  if (name) return { title: name, detail: address && address.toLowerCase() !== name.toLowerCase() ? address : '' };
  if (address) return { title: address, detail: '' };
  return { title: 'Pinned location', detail: coordinateLabel(place) };
}

const point = place => `${round6(Number(place.latitude))},${round6(Number(place.longitude))}`;
/** The place in Google Maps (the app if installed, otherwise the website). */
export function mapsSearchUrl(place) { return `https://www.google.com/maps/search/?api=1&query=${point(place)}`; }
/** Directions to the place in Google Maps. */
export function directionsUrl(place) { return `https://www.google.com/maps/dir/?api=1&destination=${point(place)}`; }

/** A name and an address for a point, from the phone's reverse geocoder (expo-location). Either may be null. */
export function placeFromGeocode(geocode) {
  if (!geocode || typeof geocode !== 'object') return { name: null, address: null };
  const street = [text(geocode.streetNumber), text(geocode.street)].filter(Boolean).join(' ');
  const parts = [street, text(geocode.district), text(geocode.city) || text(geocode.subregion), text(geocode.region), text(geocode.postalCode)].filter(Boolean);
  const unique = parts.filter((part, index) => parts.findIndex(other => other.toLowerCase() === part.toLowerCase()) === index);
  const address = text(geocode.formattedAddress) || unique.join(', ');
  // Android often gives the house number or the street itself as the "name": only a real place name (a building, a shop) is kept.
  const raw = text(geocode.name);
  const repeats = [street, text(geocode.street), text(geocode.streetNumber)].some(part => part && part.toLowerCase() === raw.toLowerCase());
  const name = raw && !/^\d+[a-z]?$/i.test(raw) && !repeats ? raw : null;
  return { name: name ? name.slice(0, 120) : null, address: address ? address.slice(0, 300) : null };
}

/** The locked-chat text when Keystone refused a file or a place because the booking is not confirmed yet; otherwise null. */
export function mediaRefusal(error) {
  return LOCKED_REASONS.has(text(error?.reason)) || LOCKED_REASONS.has(text(error?.code)) ? MEDIA_LOCKED_MESSAGE : null;
}

const SAME_FILE = 'Keystone could not read this file. Choose another one.';
const REJECTIONS = Object.freeze({
  VIDEO_TOO_LONG: 'This video is longer than 2 minutes. Choose a shorter one.',
  TOO_LARGE: 'This file is too large to send in a chat.',
  TYPE_NOT_ALLOWED_HERE: 'This kind of file can’t be sent in chats.',
  UNSUPPORTED_TYPE: SAME_FILE, TYPE_MISMATCH: SAME_FILE, MALFORMED: SAME_FILE, SIZE_MISMATCH: 'The file changed while it was sending. Tap to retry.',
  CHECKSUM_MISMATCH: 'The file changed while it was sending. Tap to retry.',
  UNSAFE_PDF: 'Keystone could not accept this PDF. Choose another one.',
  TOO_MANY_PIXELS: 'Keystone could not accept this photo. Choose another one.', DECOMPRESSION_BOMB: 'Keystone could not accept this photo. Choose another one.',
  EXECUTABLE_CONTENT: 'Keystone’s security check refused this file.', MALWARE_DETECTED: 'Keystone’s security check refused this file.',
  MODERATION_REJECTED: 'Keystone did not accept this file.', STAFF_REJECTED: 'Keystone did not accept this file.',
  UPLOAD_EXPIRED: 'The upload took too long. Tap to retry.',
});
/** Keystone's storage limits, met when an upload starts: said in plain words (Keystone's own text is meant for developers). */
const STORAGE_LIMITS = Object.freeze({
  STORAGE_QUOTA_EXCEEDED: 'Your storage for chat files is full. Ask Keystone support for help.',
  TOO_MANY_PENDING_UPLOADS: 'Too many files are still sending. Wait for them to finish, then try again.',
  STORAGE_CAPACITY_REACHED: 'Keystone can’t take new files right now. Try again later.',
});
/** Keystone's rate limit on uploads (a 429 without one of the reasons above): it counts every file sent from this connection. */
const TOO_MANY_FILES = 'Too many files sent just now. Try again in a few minutes.';
const own = (map, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null);

/** What to say when Keystone did not take a file's bytes: by its reason when it gave one, otherwise by the answer's status. */
export function uploadProblem(status, reason) {
  if (REJECTIONS[reason]) return REJECTIONS[reason];
  const limit = own(STORAGE_LIMITS, reason);
  if (limit) return limit;
  if (status === 429) return TOO_MANY_FILES;
  if (status === 413) return REJECTIONS.TOO_LARGE;
  if (status === 415 || status === 422) return SAME_FILE;
  if (status === 502 || status === 503 || status === 504) return 'Keystone’s file storage isn’t reachable right now. Your file is fine: tap to retry in a few minutes.';
  if (status === 401) return 'Your session expired. Sign in again before sending files.';
  return `Keystone could not receive this file (error ${status}). Tap to retry.`;
}

/** What to say about a file Keystone refused after receiving it (its state is REJECTED or DELETED). */
export function rejectionProblem(stateReason) {
  return REJECTIONS[stateReason] ?? 'Keystone did not accept this file. Choose another one.';
}

/**
 * What to say when Keystone refused to start an upload (`POST /media/uploads`) because of its storage limits or its rate limit; null for
 * any other refusal, whose own words are kept.
 */
export function startProblem(error) {
  const limit = own(STORAGE_LIMITS, text(error?.reason));
  if (limit) return limit;
  return Number(error?.status) === 429 ? TOO_MANY_FILES : null;
}

const ATTACH_RETRIES = Object.freeze({
  // Uploaded, but not attached to a message within a day: Keystone will never attach those files, so they are uploaded again.
  MEDIA_EXPIRED: { retry: 'restart', message: 'These files waited too long to be sent and must be uploaded again. Tap to retry.' },
  // One was still being checked: Tap to retry waits for the check and sends them, without uploading them again.
  MEDIA_NOT_READY: { retry: 'recheck', message: 'Keystone is still checking these files. Tap to retry in a moment; they won’t be uploaded again.' },
});

/**
 * When Keystone refused to attach a message's files (409): what Tap to retry does with them ('restart': upload each again under a new
 * upload key; 'recheck': wait for each one's check again, keeping its upload) and what the bubble says. Null for any other failure.
 */
export function attachRetry(error) {
  return own(ATTACH_RETRIES, text(error?.reason)) ?? own(ATTACH_RETRIES, text(error?.code));
}

/** What the bubble of a message still on its way says under its files. */
export function outgoingStatus(outgoing) {
  if (!outgoing) return '';
  if (outgoing.state === 'failed') return outgoing.error || 'Not sent.';
  if (outgoing.state === 'sending') return 'Sending…';
  const total = Number(outgoing.progress?.total) || 0;
  if (total > 1) return `Uploading ${Math.min(total, (Number(outgoing.progress?.done) || 0) + 1)} of ${total}…`;
  return outgoing.files?.some?.(file => file.kind === 'VIDEO') ? 'Uploading video…' : 'Uploading…';
}
