import { Alert } from 'react-native';
import { friendlyError } from './api';
import { blockFromError } from './chat-actions.mjs';
import { prepareForUpload, rememberLocalCopy } from './chat-media';
import { MEDIA_LOCKED_TITLE, attachRetry, mediaRefusal, type PickedChatFile, type PlacePayload } from './chat-media.mjs';
import { uploadChatFile } from './chat-upload';
import { discardPickedFile } from './picked-files';
import { partnerMessaging, type ChatBlock, type PartnerMessage } from './partner-messaging';

/**
 * The messages this phone is sending with photos, videos, documents or a place, kept here rather than in the chat screen: leaving the chat
 * does not lose them, and coming back shows the same ones still uploading, or the one that did not go with "Tap to retry" and Remove. They
 * are sent one after another, in the order they were sent, and belong to the account that sent them (another account never sees them).
 */

/** A chosen file on its way: its upload key (so a retried start is the same upload) and, once Keystone has it, its media id. */
export type OutgoingFile = PickedChatFile & { uploadKey: string; mediaId?: string; prepared?: boolean; ready?: boolean };
/** A message on its way. Its `key` is its clientMessageId, so a retry never posts it twice. */
export type Outgoing = {
  key: string; conversationId: string; ownerId: string; createdAt: string; caption: string; files: OutgoingFile[]; location: PlacePayload | null;
  state: 'uploading' | 'sending' | 'failed'; error?: string; progress?: { done: number; total: number } | null;
};
/** A chat screen showing one chat for one account, told when a message sent from it is confirmed or refused because the chat is blocked. */
export type OutgoingScreen = {
  conversationId: string; ownerId: string;
  onConfirmed: (message: PartnerMessage) => void;
  onBlocked: (block: ChatBlock) => void;
};

// These ids are retry keys, not secrets.
const newId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : n & 3 | 8).toString(16); });
const newUploadKey = () => `chat-${newId().replace(/-/g, '')}`;

let items: readonly Outgoing[] = [];
const listeners = new Set<() => void>();
const screens = new Set<OutgoingScreen>();
/** The message being uploaded now, and how to stop it (when it is taken away: Remove, another account, sign-out). */
const running = new Map<string, AbortController>();
let queue: Promise<void> = Promise.resolve();

function commit(next: readonly Outgoing[]) {
  items = next;
  for (const listener of [...listeners]) listener();
}
const find = (key: string) => items.find(item => item.key === key);
const patch = (key: string, change: Partial<Outgoing>) => commit(items.map(item => item.key === key ? { ...item, ...change } : item));
const patchFile = (key: string, index: number, change: Partial<OutgoingFile>) =>
  commit(items.map(item => item.key === key ? { ...item, files: item.files.map((file, i) => i === index ? { ...file, ...change } : file) } : item));
const screensFor = (item: Outgoing) => [...screens].filter(screen => screen.conversationId === item.conversationId && screen.ownerId === item.ownerId);

/** Takes a message off the list; its copies on the phone go too, except (once sent) its photos, which the chat keeps showing from there. */
function drop(key: string, keepPhotos = false) {
  const item = find(key);
  if (!item) return;
  running.get(key)?.abort();
  running.delete(key);
  for (const file of item.files) {
    if (keepPhotos && file.kind === 'IMAGE' && file.mediaId) rememberLocalCopy(file.mediaId, file.uri);
    else discardPickedFile(file.uri);
  }
  commit(items.filter(other => other.key !== key));
}

async function run(key: string) {
  let item = find(key);
  if (!item || item.state === 'failed') return;
  const stop = new AbortController();
  running.set(key, stop);
  patch(key, { state: item.location ? 'sending' : 'uploading', error: undefined });
  try {
    let confirmed: PartnerMessage;
    if (item.location) confirmed = await partnerMessaging.sendLocation(item.conversationId, item.location, key);
    else {
      for (let i = 0; i < item.files.length; i += 1) {
        item = find(key);
        if (!item || stop.signal.aborted) return;
        let file = item.files[i]!;
        if (file.ready && file.mediaId) continue;
        patch(key, { progress: { done: i, total: item.files.length } });
        if (!file.prepared) {
          file = { ...(await prepareForUpload(file)), uploadKey: file.uploadKey, mediaId: file.mediaId, prepared: true };
          if (!find(key)) { discardPickedFile(file.uri); return; }
          patchFile(key, i, file);
        }
        const mediaId = await uploadChatFile(item.conversationId, file, {
          uploadKey: file.uploadKey, mediaId: file.mediaId, onMediaId: id => patchFile(key, i, { mediaId: id }), signal: stop.signal,
        });
        patchFile(key, i, { mediaId, ready: true });
      }
      item = find(key);
      if (!item || stop.signal.aborted) return;
      patch(key, { state: 'sending', progress: null });
      confirmed = await partnerMessaging.sendAttachments(item.conversationId, item.files.map(file => file.mediaId!), item.caption, key);
    }
    const sent = find(key);
    if (!sent) return;
    // Its photos stay on the phone to be shown from there; videos and documents are large and are read from Keystone when opened.
    drop(key, true);
    for (const screen of screensFor(sent)) screen.onConfirmed(confirmed);
  } catch (cause) {
    const failed = find(key);
    if (!failed || stop.signal.aborted) return;
    const refusal = mediaRefusal(cause), block = blockFromError(cause);
    if (refusal || block) {
      drop(key);
      if (block) { for (const screen of screensFor(failed)) screen.onBlocked(block); }
      else Alert.alert(MEDIA_LOCKED_TITLE, refusal!);
      return;
    }
    // Keystone would not attach the files (409): they waited too long to be attached, so Tap to retry uploads each again under a new key;
    // or one was still being checked, so Tap to retry waits for each one's check again (its upload is kept).
    const attach = failed.location ? null : attachRetry(cause);
    if (attach) {
      const files = failed.files.map(file => (attach.retry === 'restart' ? { ...file, mediaId: undefined, ready: false, uploadKey: newUploadKey() } : { ...file, ready: false }));
      patch(key, { files, state: 'failed', error: attach.message, progress: null });
      return;
    }
    patch(key, { state: 'failed', error: friendlyError(cause), progress: null });
  } finally {
    if (running.get(key) === stop) running.delete(key);
  }
}
const schedule = (key: string) => { queue = queue.then(() => run(key)).catch(() => undefined); };

export const chatOutgoing = {
  /** For useSyncExternalStore: told whenever the list changes. */
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  /** Every message on its way (the same array until something changes). */
  snapshot: () => items,
  /** A chat screen on show; returns how to take it away again. */
  attach(screen: OutgoingScreen) {
    screens.add(screen);
    return () => { screens.delete(screen); };
  },
  /** Sends files (with the caption as the message's text) or a place as one new message. */
  enqueue(conversationId: string, ownerId: string, files: PickedChatFile[], caption: string, location: PlacePayload | null) {
    chatOutgoing.keepOwner(ownerId);
    const item: Outgoing = {
      key: newId(), conversationId, ownerId, createdAt: new Date().toISOString(), caption, location,
      files: files.map(file => ({ ...file, uploadKey: newUploadKey() })), state: location ? 'sending' : 'uploading',
      progress: files.length ? { done: 0, total: files.length } : null,
    };
    commit([item, ...items]);
    schedule(item.key);
  },
  /** Tap to retry: the same message again, carrying on from what already reached Keystone. */
  retry(key: string) {
    const item = find(key);
    if (!item || item.state !== 'failed') return;
    patch(key, { state: item.location ? 'sending' : 'uploading', error: undefined });
    schedule(key);
  },
  /** Remove: a message that did not go is taken away, with its copies on the phone. */
  remove(key: string) {
    if (find(key)?.state === 'failed') drop(key);
  },
  /** Another account on this phone never sees (or finishes) what the last one was sending. */
  keepOwner(ownerId: string | null | undefined) {
    for (const item of items) if (item.ownerId !== ownerId) drop(item.key);
  },
  /** Sign-out or an expired session: everything on its way stops and goes. */
  clear() {
    for (const item of items) drop(item.key);
  },
};
