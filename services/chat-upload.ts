import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { api, API_BASE_URL, accessToken } from './api';
import { getMediaUploadPolicy } from './media-upload-policy';
import { CHAT_SCAN_DELAYS_MS, fileSizeLabel, mediaKind, rejectionProblem, startProblem, uploadProblem, uploadTimeoutMs, type PickedChatFile } from './chat-media.mjs';

/** Every chat file is uploaded for this purpose, against the chat it is sent in. */
const CONTEXT = 'CHAT_ATTACHMENT';
/** Why Keystone refused an upload that Try again starts afresh (the file itself was not refused). */
const RESTARTABLE = new Set(['UPLOAD_EXPIRED', 'SIZE_MISMATCH', 'CHECKSUM_MISMATCH']);
type MediaRecord = { id: string; state: string; stateReason?: string | null; created?: boolean };
export type ChatUploadOptions = {
  /** Sent as `clientUploadId`: a start that reached Keystone but whose answer was lost returns the same upload when it is tried again. */
  uploadKey: string;
  /** The upload an earlier attempt started: Try again carries on from where that one stopped instead of sending the file again. */
  mediaId?: string | null;
  /** Told the upload's id as soon as Keystone gives it, so a retry can resume it. */
  onMediaId?: (id: string) => void;
  signal?: AbortSignal;
  /** How long sending the bytes may take before it counts as stalled; by default from the file's size (uploadTimeoutMs). */
  putTimeoutMs?: number;
  delays?: readonly number[];
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const status = async (id: string, signal?: AbortSignal) => {
  const { data } = await api.get<MediaRecord>(`/media/${encodeURIComponent(id)}/status`, { signal });
  if (data?.id !== id || typeof data.state !== 'string') throw new Error('Keystone returned an invalid file status.');
  return data;
};

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Upload cancelled.')); return; }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(new Error('Upload cancelled.')); };
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/**
 * Sends one chosen file to Keystone for a chat and waits until it has passed the security scan, the same way as the partner's other
 * uploads: Keystone is told the file's name, type and size on disk (`POST /media/uploads`, context CHAT_ATTACHMENT, contextId = the chat),
 * the bytes go to the authenticated upload route (`PUT /media/:id/content`), and the scan is asked for once while the file waits for one.
 * Returns the file's media id once it is AVAILABLE, ready to be attached to a message.
 */
export async function uploadChatFile(conversationId: string, file: PickedChatFile, options: ChatUploadOptions): Promise<string> {
  const { signal } = options;
  let media: MediaRecord | null = options.mediaId ? await status(options.mediaId, signal).catch(() => null) : null;
  let key = options.uploadKey;
  if (media && (media.state === 'REJECTED' || media.state === 'DELETED')) {
    // Only an upload that ran out of time, or whose bytes arrived different from the file (its size or checksum), is started again, under
    // a new key: Keystone keeps answering the old one with the refused upload.
    if (!RESTARTABLE.has(media.stateReason ?? '')) throw new Error(rejectionProblem(media.stateReason));
    media = null; key = `${key.slice(0, 40)}-${Date.now().toString(36)}`;
  }
  const nativeFile = new File(file.uri);
  if (!media || media.state === 'UPLOADING') {
    // What is sent is the app's own copy, so its size on disk is the one that counts (a picker's reported size is often wrong).
    if (!nativeFile.exists) throw new Error('The chosen file is no longer on this phone. Choose it again.');
    const size = nativeFile.size;
    if (!Number.isSafeInteger(size) || size < 12) throw new Error('This file is empty or too small to send.');
    if (!media) {
      const contentType = file.mimeType.toLowerCase();
      const policy = await getMediaUploadPolicy();
      const rule = policy?.purposes?.[CONTEXT]?.[contentType];
      if (!rule) throw new Error(mediaKind(contentType) === 'VIDEO' ? 'Keystone isn’t taking videos in chats yet. Send a photo instead.' : 'This kind of file can’t be sent in chats.');
      if (size > rule.maxBytes) throw new Error(`This file is too large to send in a chat. The most is ${fileSizeLabel(rule.maxBytes)}.`);
      const { data } = await api.post<MediaRecord>('/media/uploads', {
        context: CONTEXT, contextId: conversationId, fileName: file.name.trim().slice(0, 255) || 'file', contentType, sizeBytes: size, clientUploadId: key,
      }, { signal }).catch((cause: unknown) => {
        // Keystone's storage limits and its rate limit are said in plain words; any other refusal keeps Keystone's own.
        const problem = startProblem(cause);
        throw problem ? new Error(problem) : cause;
      });
      if (!data?.id || typeof data.state !== 'string') throw new Error('Keystone could not start this upload. Tap to retry.');
      media = data;
      options.onMediaId?.(data.id);
    }
    if (media.state === 'UPLOADING') {
      const token = await accessToken();
      if (!token) throw new Error('Your session expired. Sign in again before sending files.');
      // The phone's HTTP client never gives up on a connection that silently stopped, so the transfer has its own time limit; it then
      // fails like any other, and Tap to retry carries on through the upload's status.
      const transfer = new AbortController();
      const stop = () => transfer.abort();
      if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
      const timer = setTimeout(stop, options.putTimeoutMs ?? uploadTimeoutMs(size));
      try {
        let response: Awaited<ReturnType<typeof expoFetch>>;
        try {
          response = await expoFetch(`${API_BASE_URL}/media/${encodeURIComponent(media.id)}/content`, {
            method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: nativeFile, signal: transfer.signal,
          });
        } catch (cause) {
          if (transfer.signal.aborted && !signal?.aborted) throw new Error('The upload stopped responding. Check your connection and tap to retry.');
          throw cause;
        }
        if (!response.ok) {
          // Keystone says why it refused a file (`reason`, e.g. VIDEO_TOO_LONG); a storage outage says so instead of blaming the file.
          const answer = await response.json().catch(() => null) as { reason?: unknown } | null;
          throw new Error(uploadProblem(response.status, typeof answer?.reason === 'string' ? answer.reason : null));
        }
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      }
    }
  }
  return (await waitForScan(media.id, options)).id;
}

/**
 * Waits for Keystone's security scan, asking for a scan once when the file is waiting for one. Throws the reason when Keystone refused the
 * file, and a "still checking" message when the scan has not finished after about a minute (Try again then resumes, without uploading).
 */
export async function waitForScan(id: string, options: Pick<ChatUploadOptions, 'signal' | 'delays' | 'sleep'> = {}): Promise<MediaRecord> {
  const delays = options.delays ?? CHAT_SCAN_DELAYS_MS, sleep = options.sleep ?? pause;
  let media = await status(id, options.signal), asked = false;
  for (let waited = 0; ;) {
    if (media.state === 'AVAILABLE') return media;
    if (media.state === 'REJECTED' || media.state === 'DELETED') throw new Error(rejectionProblem(media.stateReason));
    if (media.state === 'QUARANTINED' && !asked) {
      asked = true;
      try {
        const { data } = await api.post<MediaRecord>(`/media/${encodeURIComponent(id)}/scan`, {}, { signal: options.signal });
        if (data?.id === id && typeof data.state === 'string') { media = data; continue; }
      } catch { /* The scanner may be busy; keep checking the status instead. */ }
    }
    if (waited >= delays.length) throw new Error('Keystone is still checking this file. Tap to retry in a moment; it won’t be uploaded again.');
    await sleep(delays[waited]!, options.signal);
    waited += 1;
    media = await status(id, options.signal);
  }
}
