import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Platform } from 'react-native';
import { captureWithCamera, openChatDocument, pickDocument, pickFromGallery, useMediaToken } from '@/services/chat-media';
import {
  MAX_ATTACHMENTS, MEDIA_LOCKED_MESSAGE, MEDIA_LOCKED_TITLE, documentProblem, fileSizeLabel, videoProblem, type PickedChatFile, type PlacePayload,
} from '@/services/chat-media.mjs';
import { chatOutgoing, type Outgoing } from '@/services/chat-outgoing';
import { discardPickedFile } from '@/services/picked-files';
import type { ChatAttachment, ChatBlock, PartnerMessage } from '@/services/partner-messaging';
import { AttachSheet, type AttachChoice } from './AttachSheet';
import { LocationPicker } from './LocationPicker';
import { MediaPreview } from './MediaPreview';
import { ImageViewer, VideoViewer } from './MediaViewers';
import type { MediaOpen } from './MessageMedia';

/**
 * A message this phone is sending with photos, videos, documents or a place (services/chat-outgoing.ts). It shows in the chat at once, with
 * its progress; if it did not go it stays, with "Tap to retry" (its key is its clientMessageId, so a retry never posts it twice) or Remove.
 */
export type OutgoingView = Pick<Outgoing, 'state' | 'error' | 'progress' | 'files'>;
/** A file of a message on screen; `localUri` is the copy on this phone, for one still on its way. */
export type ShownAttachment = ChatAttachment & { localUri?: string };
/** A message as the chat draws it: from Keystone, or still on its way from this phone (`outgoing`). */
export type ShownMessage = Omit<PartnerMessage, 'attachments'> & { attachments?: ShownAttachment[]; outgoing?: OutgoingView };

function shownOf(item: Outgoing): ShownMessage {
  return {
    id: item.key, senderId: item.ownerId, body: item.caption, type: 'TEXT', createdAt: item.createdAt, seq: null, deliveryStatus: 'PENDING', clientMessageId: item.key,
    attachments: item.files.map(file => ({ mediaId: file.mediaId ?? file.uri, fileName: file.name, mimeType: file.mimeType, sizeBytes: file.size ?? 0, description: null, localUri: file.uri })),
    location: item.location, outgoing: { state: item.state, error: item.error, progress: item.progress, files: item.files },
  };
}

type Options = {
  conversationId?: string; ownerId?: string;
  /** The chat's details have arrived and the partner may write in it. */
  ready: boolean;
  /** Keystone does not take files or places in this chat yet (`contactSharing` is not UNLOCKED). */
  locked: boolean;
  /** A message sent from here, as Keystone confirmed it (only for the chat and account still on screen). */
  onConfirmed: (message: PartnerMessage) => void;
  /** Keystone refused it because the chat is blocked. */
  onBlocked: (block: ChatBlock) => void;
  /**
   * A PDF picked with Document may go as the partner's quote instead, where the customer has a request to quote here: what "Send as a quote"
   * does with the file, or null (no such request, or not a chat where this partner quotes). Decided at once from what the chat already read,
   * so the confirm step never waits on Keystone.
   */
  quoteFile?: () => ((file: PickedChatFile) => void) | null;
};

/**
 * Photos, videos, documents and places for one chat screen: the paperclip's sheet, the camera, the pickers and the preview, the messages on
 * their way (kept in services/chat-outgoing.ts, so leaving the chat and coming back shows them as they are), and the full-screen viewers.
 */
export function useChatMedia({ conversationId, ownerId, ready, locked, onConfirmed, onBlocked, quoteFile }: Options) {
  const { token, renew, refresh } = useMediaToken();
  const [attachOpen, setAttachOpen] = useState(false);
  const [preview, setPreview] = useState<PickedChatFile[] | null>(null);
  const [placing, setPlacing] = useState(false);
  const [viewing, setViewing] = useState<MediaOpen | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const latest = useRef({ conversationId, ownerId, onConfirmed, onBlocked, quoteFile });
  latest.current = { conversationId, ownerId, onConfirmed, onBlocked, quoteFile };
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const picking = useRef(false);
  /** What was chosen in the attach sheet, opened once the sheet's window has gone. */
  const chosen = useRef<AttachChoice | null>(null);

  const all = useSyncExternalStore(chatOutgoing.subscribe, chatOutgoing.snapshot);
  // Another account on this phone never sees (or finishes) what the last one was sending.
  useEffect(() => { if (ownerId) chatOutgoing.keepOwner(ownerId); }, [ownerId]);
  // This screen is told when a message sent in its chat is confirmed, or refused because the chat is blocked.
  useEffect(() => {
    if (!conversationId || !ownerId) return;
    return chatOutgoing.attach({
      conversationId, ownerId,
      onConfirmed: message => latest.current.onConfirmed(message),
      onBlocked: block => latest.current.onBlocked(block),
    });
  }, [conversationId, ownerId]);
  // This screen showing another chat: nothing chosen or opened for the last one stays open over it (what is on its way still goes).
  const shownChat = useRef(conversationId);
  useEffect(() => {
    if (shownChat.current === conversationId) return;
    shownChat.current = conversationId;
    for (const file of previewRef.current ?? []) discardPickedFile(file.uri);
    chosen.current = null;
    setAttachOpen(false); setPreview(null); setPlacing(false); setViewing(null);
  }, [conversationId]);

  const enqueue = (files: PickedChatFile[], caption: string, location: PlacePayload | null) => {
    const { conversationId: chat, ownerId: owner } = latest.current;
    if (!chat || !owner) { for (const file of files) discardPickedFile(file.uri); return; }
    chatOutgoing.enqueue(chat, owner, files, caption, location);
  };

  /** Files and places can be shared here: otherwise the partner is told when they can be. */
  const allowed = () => {
    if (!ready || !latest.current.conversationId) return false;
    if (locked) { Alert.alert(MEDIA_LOCKED_TITLE, MEDIA_LOCKED_MESSAGE); return false; }
    return true;
  };
  /** One picker at a time; anything that went wrong opening it is said in plain words. */
  const withPicker = async (work: () => Promise<void>) => {
    if (picking.current) return;
    picking.current = true;
    try { await work(); }
    catch (cause) { Alert.alert('That didn’t open', cause instanceof Error && cause.message ? cause.message : 'Please try again.'); }
    finally { picking.current = false; }
  };
  /** Takes out videos that are too long, too big or of another format (saying why) and adds the rest to the preview. */
  const toPreview = (picked: PickedChatFile[]) => {
    const fine: PickedChatFile[] = [], problems: string[] = [];
    for (const file of picked) {
      const problem = file.kind === 'VIDEO' ? videoProblem(file) : null;
      if (problem) { problems.push(problem); discardPickedFile(file.uri); } else fine.push(file);
    }
    if (problems.length) Alert.alert(fine.length ? 'Some items were left out' : 'This can’t be sent', [...new Set(problems)].join('\n'));
    if (!fine.length) return;
    const merged = [...(previewRef.current ?? []), ...fine];
    for (const extra of merged.slice(MAX_ATTACHMENTS)) discardPickedFile(extra.uri);
    setPreview(merged.slice(0, MAX_ATTACHMENTS));
  };
  const fromGallery = () => withPicker(async () => {
    const picked = await pickFromGallery(MAX_ATTACHMENTS - (previewRef.current?.length ?? 0));
    if (picked) toPreview(picked);
  });
  const fromCamera = () => withPicker(async () => {
    const taken = await captureWithCamera();
    if (taken) toPreview(taken);
  });
  const fromDocuments = () => withPicker(async () => {
    const file = await pickDocument();
    if (!file) return;
    const problem = documentProblem(file);
    if (problem) { discardPickedFile(file.uri); Alert.alert('This document can’t be sent', problem); return; }
    // Where the customer has a request to quote, the same PDF can go as the partner's quote, beside sending it as a file.
    const asQuote = latest.current.quoteFile?.() ?? null;
    const about = [file.name, fileSizeLabel(file.size)].filter(Boolean).join(' · ');
    Alert.alert('Send this document?', asQuote ? `${about}\n\nSend it in the chat as a file, or as your quote for their request.` : about, [
      { text: 'Cancel', style: 'cancel', onPress: () => discardPickedFile(file.uri) },
      // The quote form takes the file from here (it is uploaded to the quote, not posted in the chat).
      ...(asQuote ? [{ text: 'Send as a quote', onPress: () => asQuote(file) }] : []),
      { text: asQuote ? 'Send as a file' : 'Send', onPress: () => enqueue([file], '', null) },
    ], { cancelable: true, onDismiss: () => discardPickedFile(file.uri) });
  });
  /**
   * The sheet hands over its choice as it finishes sliding away, while its window is still on screen. The picker, the camera or the place
   * picker opens only once that window has gone: on iOS one presented over a window being taken away is taken away with it.
   */
  const choose = (choice: AttachChoice) => { chosen.current = choice; };
  useEffect(() => {
    if (attachOpen || !chosen.current) return;
    const choice = chosen.current;
    chosen.current = null;
    const timer = setTimeout(() => {
      if (choice === 'document') void fromDocuments();
      else if (choice === 'camera') void fromCamera();
      else if (choice === 'gallery') void fromGallery();
      else setPlacing(true);
    }, Platform.OS === 'ios' ? 350 : 0);
    return () => clearTimeout(timer);
    // Only the sheet going away opens what was chosen in it.
  }, [attachOpen]);

  const openDocument = (messageId: string, file: ChatAttachment) => {
    const chat = latest.current.conversationId;
    if (!chat || opening) return;
    setOpening(file.mediaId);
    void openChatDocument(chat, messageId, file)
      .catch(cause => Alert.alert('The document didn’t open', cause instanceof Error && cause.message ? cause.message : 'Please try again.'))
      .finally(() => setOpening(null));
  };

  const outgoing = useMemo(() => all.filter(item => item.conversationId === conversationId && item.ownerId === ownerId).map(shownOf),
    [all, conversationId, ownerId]);

  return {
    token, renewToken: renew, outgoing, opening, attachOpen, preview, placing, viewing,
    /** The paperclip: the sheet of Document, Camera, Gallery and Location. */
    openAttach: () => { if (allowed()) setAttachOpen(true); },
    /** The camera button beside it: straight to the camera. */
    openCamera: () => { if (allowed()) void fromCamera(); },
    closeAttach: () => setAttachOpen(false),
    choose,
    addMore: () => { void fromGallery(); },
    removeFromPreview: (index: number) => {
      const files = previewRef.current ?? [];
      const gone = files[index];
      if (gone) discardPickedFile(gone.uri);
      const rest = files.filter((_, i) => i !== index);
      setPreview(rest.length ? rest : null);
    },
    cancelPreview: () => { for (const file of previewRef.current ?? []) discardPickedFile(file.uri); setPreview(null); },
    sendPreview: (files: PickedChatFile[], caption: string) => { setPreview(null); enqueue(files, caption, null); },
    closePlace: () => setPlacing(false),
    sendPlace: (place: PlacePayload) => { setPlacing(false); enqueue([], '', place); },
    retry: (key: string) => chatOutgoing.retry(key),
    remove: (key: string) => chatOutgoing.remove(key),
    open: (open: MediaOpen) => {
      if (open.kind === 'document') { openDocument(open.messageId, open.file); return; }
      // The viewers load with the newest sign-in token: the session may have been renewed since this chat opened.
      const chat = latest.current.conversationId;
      void refresh().then(() => { if (latest.current.conversationId === chat) setViewing(open); });
    },
    closeViewer: () => setViewing(null),
  };
}
export type ChatMedia = ReturnType<typeof useChatMedia>;

/** The sheet, preview, location picker and viewers of a chat's media, drawn over the chat while open. */
export function ChatMediaModals({ media, conversationId, title }: { media: ChatMedia; conversationId: string; title: string }) {
  const viewing = media.viewing;
  return (
    <>
      {media.attachOpen ? <AttachSheet onClosed={media.closeAttach} onChoose={media.choose} /> : null}
      {media.preview ? (
        <MediaPreview files={media.preview} title={title} onClose={media.cancelPreview} onSend={media.sendPreview} onAddMore={media.addMore} onRemove={media.removeFromPreview} />
      ) : null}
      {media.placing ? <LocationPicker onClose={media.closePlace} onSend={media.sendPlace} /> : null}
      {viewing?.kind === 'images' ? (
        <ImageViewer conversationId={conversationId} messageId={viewing.messageId} images={viewing.images} start={viewing.start} caption={viewing.caption}
          title={title} token={media.token} renewToken={media.renewToken} onClose={media.closeViewer} />
      ) : viewing?.kind === 'video' ? (
        <VideoViewer conversationId={conversationId} messageId={viewing.messageId} video={viewing.video} title={title} token={media.token} onClose={media.closeViewer} />
      ) : null}
    </>
  );
}
