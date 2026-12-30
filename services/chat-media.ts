import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';
import { api, API_BASE_URL, accessToken } from './api';
import {
  IMAGE_QUALITY, MAX_ATTACHMENTS, MAX_VIDEO_SECONDS, attachmentPath, imageProblem, imageResize, jpegName, pickedDocument, pickedMedia, safeFileName,
  videoTypeFromHeader, type PickedChatFile,
} from './chat-media.mjs';
import { discardPickedFile } from './picked-files';
import type { ChatAttachment } from './partner-messaging';

/**
 * The phone's side of photos, videos, documents and places in a chat: the pickers and the camera (asking for permission only at the moment
 * of use), making a photo ready to send, and opening a file someone sent. The rules themselves are in chat-media.mjs.
 */

/**
 * Native modules added for chat media are loaded only when used, and a build of the app made before they were added still opens its chats:
 * a missing one is null here, never a crash.
 */
function optional<T>(load: () => T): T | null {
  try { return load(); } catch { return null; }
}
const manipulator = () => optional(() => require('expo-image-manipulator') as typeof import('expo-image-manipulator'));
const intentLauncher = () => optional(() => require('expo-intent-launcher') as typeof import('expo-intent-launcher'));
const sharing = () => optional(() => require('expo-sharing') as typeof import('expo-sharing'));

/** Asks the partner to turn a permission on in Settings, after they (or an earlier choice) declined it. */
export function offerSettings(title: string, message: string) {
  Alert.alert(title, message, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
  ]);
}

/** Photos and videos from the phone's gallery, up to `limit` (at most five) in one go. Null when the partner chose nothing. */
export async function pickFromGallery(limit = MAX_ATTACHMENTS): Promise<PickedChatFile[] | null> {
  const chosen = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: Math.max(1, Math.min(limit, MAX_ATTACHMENTS)),
    orderedSelection: true, quality: 1, exif: false,
  });
  if (chosen.canceled) return null;
  return pickedMedia(chosen.assets);
}

/**
 * A photo or a video (at most two minutes) taken with the camera now. The camera is asked for here, when the partner taps it; on Android
 * the microphone too, for a video's sound (declining it still lets them take photos and videos).
 */
export async function captureWithCamera(): Promise<PickedChatFile[] | null> {
  const camera = await ImagePicker.requestCameraPermissionsAsync();
  if (!camera.granted) {
    offerSettings('Camera access is off', 'To take a photo or video for this chat, allow Keystone Partner to use the camera in Settings.');
    return null;
  }
  if (Platform.OS === 'android') {
    try {
      const microphone = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
      if (!await PermissionsAndroid.check(microphone)) {
        await PermissionsAndroid.request(microphone, {
          title: 'Record sound with videos?', message: 'Keystone Partner uses the microphone only for the sound of a video you take to send in a chat.',
          buttonPositive: 'Continue',
        });
      }
    } catch { /* The camera still works without it. */ }
  }
  const taken = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images', 'videos'], videoMaxDuration: MAX_VIDEO_SECONDS, quality: IMAGE_QUALITY, exif: false,
  });
  if (taken.canceled) return null;
  return pickedMedia(taken.assets);
}

/** A PDF from the phone's files, copied into the app's cache for sending. Null when the partner chose nothing. */
export async function pickDocument(): Promise<PickedChatFile | null> {
  const chosen = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  if (chosen.canceled) return null;
  const file = pickedDocument(chosen.assets?.[0]);
  if (!file) throw new Error('The selected document could not be opened.');
  return file;
}

/**
 * A video's type as its first 12 bytes say, the way Keystone reads them (it refuses a declared type that differs): so an iPhone .MOV saved
 * again as .mp4, or the reverse, still goes. The picker's type is kept when the bytes cannot be read or say neither.
 */
async function videoType(file: PickedChatFile): Promise<string> {
  try {
    const handle = new File(file.uri).open(FileMode.ReadOnly);
    try { return videoTypeFromHeader(await handle.readBytes(12)) ?? file.mimeType; } finally { handle.close(); }
  } catch { return file.mimeType; }
}

/**
 * A photo made ready to send: at most 1600 pixels on its longer side and saved again as a JPEG at quality 0.8 (which also turns an iPhone's
 * HEIC photo into a JPEG and leaves out where it was taken), then at most 5 MB. Videos and documents go as they are, a video with the type
 * its own bytes say.
 */
export async function prepareForUpload(file: PickedChatFile): Promise<PickedChatFile> {
  if (file.kind === 'VIDEO') {
    const mimeType = await videoType(file);
    return mimeType === file.mimeType ? file : { ...file, mimeType };
  }
  if (file.kind !== 'IMAGE') return file;
  const tools = manipulator();
  if (!tools) {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimeType)) return file;
    throw new Error('Update Keystone Partner to send this kind of photo.');
  }
  const { ImageManipulator, SaveFormat } = tools;
  // Each step holds a decoded photo in native memory: it is let go as soon as the next one is made.
  const render = async (context: ReturnType<typeof ImageManipulator.manipulate>) => {
    try { return await context.renderAsync(); } finally { context.release(); }
  };
  let image = await render(ImageManipulator.manipulate(file.uri));
  let saved: Awaited<ReturnType<typeof image.saveAsync>>;
  try {
    const resize = imageResize(image.width, image.height);
    if (resize) { const smaller = await render(ImageManipulator.manipulate(image).resize(resize)); image.release(); image = smaller; }
    saved = await image.saveAsync({ compress: IMAGE_QUALITY, format: SaveFormat.JPEG });
  } finally { image.release(); }
  const size = new File(saved.uri).size;
  const problem = imageProblem(size);
  if (problem) { discardPickedFile(saved.uri); throw new Error(problem); }
  // The picker's own copy is no longer needed once the smaller one is made.
  if (saved.uri !== file.uri) discardPickedFile(file.uri);
  return { ...file, uri: saved.uri, name: jpegName(file.name), mimeType: 'image/jpeg', size, width: saved.width, height: saved.height };
}

/**
 * Photos this phone sent, by media id: shown from the copy on the phone (at once, and while Keystone holds the message for checking) instead
 * of being downloaded again. The copies are deleted when the session ends (picked-files.ts).
 */
const localCopies = new Map<string, string>();
export function rememberLocalCopy(mediaId: string, uri: string) { localCopies.set(mediaId, uri); }
export function localCopy(mediaId: string) { return localCopies.get(mediaId) ?? null; }

/** Where a message's file is read from: the chat's authenticated attachment route. */
export function attachmentUrl(conversationId: string, messageId: string, mediaId: string) {
  return `${API_BASE_URL}${attachmentPath(conversationId, messageId, mediaId)}`;
}

let sharedToken: string | null = null;
let renewing: Promise<string | null> | null = null;
let renewedAt = 0;
/**
 * Renews the sign-in session once for everyone who asks at the same time: every photo refused in the same moment (the token expired while
 * the app sat idle) waits for the same renewal and then has the new token, instead of reading the old one while it runs. Keystone is asked
 * at most every 20 seconds; within that, this is the token stored now.
 */
function renewSession(): Promise<string | null> {
  if (renewing) return renewing;
  const ask = Date.now() - renewedAt > 20_000;
  if (ask) renewedAt = Date.now();
  const run = (async () => {
    // Any signed-in request renews an expired session (services/api.ts); this one is cheap.
    if (ask) await api.get('/auth/me').catch(() => undefined);
    const token = await accessToken().catch(() => null);
    sharedToken = token;
    return token;
  })();
  renewing = run;
  void run.finally(() => { if (renewing === run) renewing = null; });
  return run;
}

/** After a photo loaded with `used` was refused: renews the session and says whether there is a newer token to try it with. */
export async function renewMediaToken(used: string | null): Promise<boolean> {
  const after = await renewSession();
  return Boolean(after) && after !== used;
}

/**
 * The sign-in token for loading a chat's photos and videos (they are private: each request carries `Authorization: Bearer …`). `renew`
 * renews the session when a photo loaded with `used` was refused (the token may have expired) and reports whether there is a newer token;
 * `refresh` reads the newest stored token (the session may have been renewed since the screen opened), e.g. before a viewer opens.
 */
export function useMediaToken() {
  const [token, setToken] = useState<string | null>(sharedToken);
  useEffect(() => {
    let live = true;
    void accessToken().then(value => { sharedToken = value; if (live) setToken(value); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const renew = useCallback(async (used: string | null) => {
    const changed = await renewMediaToken(used);
    setToken(sharedToken);
    return changed;
  }, []);
  const refresh = useCallback(async () => {
    const value = await accessToken().catch(() => null);
    sharedToken = value;
    setToken(value);
    return value;
  }, []);
  return { token, renew, refresh };
}

/**
 * A message's file saved on the phone (in the cache, once per file): documents are opened from it, and a video that would not stream plays
 * from it. A download refused because the sign-in expired while the chat sat open is tried once more after the session is renewed.
 */
export async function downloadAttachment(conversationId: string, messageId: string, file: Pick<ChatAttachment, 'mediaId' | 'fileName' | 'mimeType'>): Promise<File> {
  const folder = new Directory(Paths.cache, 'ChatFiles', file.mediaId);
  folder.create({ intermediates: true, idempotent: true });
  const name = file.mimeType === 'application/pdf' ? safeFileName(file.fileName) : `video.${file.mimeType === 'video/quicktime' ? 'mov' : 'mp4'}`;
  const target = new File(folder, name);
  if (target.exists && (target.size ?? 0) > 0) return target;
  // Downloaded beside it first, so a download cut short never leaves half a file that looks finished.
  const part = new File(folder, 'download.part');
  for (let attempt = 0; ; attempt += 1) {
    const token = await accessToken();
    if (!token) throw new Error('Your session expired. Sign in again to open this file.');
    try {
      await File.downloadFileAsync(attachmentUrl(conversationId, messageId, file.mediaId), part, { headers: { Authorization: `Bearer ${token}` }, idempotent: true });
      if (!part.exists || !(part.size > 0)) throw new Error('empty');
      await part.move(target);
      return target;
    } catch {
      try { if (part.exists) part.delete(); } catch { /* removed with the cache */ }
      if (attempt > 0) throw new Error('This file didn’t download. Check your connection and try again.');
      await renewSession();
    }
  }
}

/** Opens a PDF someone sent: downloaded once, then shown in the phone's PDF viewer (Android) or the share sheet's preview (iOS). */
export async function openChatDocument(conversationId: string, messageId: string, file: ChatAttachment): Promise<void> {
  const saved = await downloadAttachment(conversationId, messageId, file);
  if (Platform.OS === 'android') {
    const launcher = intentLauncher();
    if (launcher) {
      try {
        // FLAG_GRANT_READ_URI_PERMISSION: the viewer may read this one file through the app's file provider.
        await launcher.startActivityAsync('android.intent.action.VIEW', { data: saved.contentUri, type: 'application/pdf', flags: 1 });
        return;
      } catch { throw new Error('No app on this phone opens PDFs. Install a PDF reader and try again.'); }
    }
  } else {
    const share = sharing();
    if (share && await share.isAvailableAsync()) { await share.shareAsync(saved.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' }); return; }
  }
  await File.preview(saved, { mimeType: 'application/pdf' });
}
