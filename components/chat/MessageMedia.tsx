import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { attachmentUrl, localCopy } from '@/services/chat-media';
import { directionsUrl, fileSizeLabel, locationLines, mapsSearchUrl, messageMedia, outgoingStatus, tileGrid, type MediaTile, type PlacePayload } from '@/services/chat-media.mjs';
import type { ChatAttachment } from '@/services/partner-messaging';
import { Icon, ProgressBar, type, useTokens } from '@/ui';
import type { OutgoingView, ShownAttachment, ShownMessage } from './useChatMedia';

/** How wide a bubble's photos, videos, documents and places are. */
export const MEDIA_WIDTH = 248;
const GAP = 3;
const HALF = (MEDIA_WIDTH - GAP) / 2;

/** What a tap on a bubble's media opens. */
export type MediaOpen =
  | { kind: 'images'; messageId: string; images: ChatAttachment[]; start: number; caption: string | null }
  | { kind: 'video'; messageId: string; video: ChatAttachment }
  | { kind: 'document'; messageId: string; file: ChatAttachment };

type Props = {
  message: ShownMessage;
  conversationId: string;
  token: string | null;
  /** Renews the session after a photo loaded with `used` was refused; true when there is a newer token to try. */
  renewToken: (used: string | null) => Promise<boolean>;
  onOpen: (open: MediaOpen) => void;
  /** The document being downloaded to open, if any. */
  opening: string | null;
  onRetry: (key: string) => void;
  onRemove: (key: string) => void;
};

/**
 * The photos, videos, documents and place of one message, WhatsApp style, inside its bubble: one photo or a 2×2 grid ("+N" for more), dark
 * video tiles with a play button, a card per PDF, and a place card that opens Google Maps. A message still on its way from this phone shows its
 * progress, or "Tap to retry" and Remove if it did not go.
 */
export function MessageMedia({ message, conversationId, token, renewToken, onOpen, opening, onRetry, onRemove }: Props) {
  const t = useTokens();
  const { visual, documents, location } = messageMedia(message);
  const outgoing = message.outgoing;
  const sent = !outgoing;
  const { shown, more } = tileGrid(visual);
  const images = visual.filter(file => file.kind === 'IMAGE');
  // A photo still on its way, or one this phone sent, is shown from the copy on the phone.
  const local = (file: MediaTile<ShownAttachment>) => file.localUri ?? localCopy(file.mediaId);
  const open = (file: MediaTile<ShownAttachment>) => {
    if (!sent) return;
    if (file.kind === 'VIDEO') onOpen({ kind: 'video', messageId: message.id, video: file });
    else onOpen({ kind: 'images', messageId: message.id, images, start: Math.max(0, images.findIndex(image => image.mediaId === file.mediaId)), caption: message.body ?? null });
  };
  const single = shown.length === 1;
  const known = outgoing?.files[0];
  const singleHeight = known?.width && known.height ? Math.max(150, Math.min(330, Math.round(MEDIA_WIDTH * known.height / known.width))) : 220;
  const tileStyle = (i: number): StyleProp<ViewStyle> => {
    if (single) return { width: MEDIA_WIDTH, height: singleHeight };
    if (shown.length === 2) return { width: HALF, height: 170 };
    if (shown.length === 3 && i === 2) return { width: MEDIA_WIDTH, height: HALF };
    return { width: HALF, height: HALF };
  };
  return (
    <View style={styles.wrap}>
      {shown.length ? (
        <View style={styles.grid}>
          {shown.map((file, i) => {
            const covered = more > 0 && i === 3;
            const label = file.kind === 'VIDEO' ? `Video, ${fileSizeLabel(file.sizeBytes)}` : `Photo ${images.indexOf(file) + 1} of ${images.length}`;
            return (
              <Pressable key={`${file.mediaId}-${i}`} onPress={() => open(file)} disabled={!sent} accessibilityRole="button"
                accessibilityLabel={covered ? `${label}, and ${more - 1} more` : label} accessibilityHint={sent ? 'Opens it full screen' : undefined}
                style={[styles.tile, tileStyle(i)]}>
                {file.kind === 'VIDEO' ? (
                  <View style={[styles.fill, styles.video]}>
                    <View style={styles.play}><Icon name="play" size={22} color="#FFFFFF" filled /></View>
                    <View style={styles.videoInfo}>
                      <Icon name="video" size={14} color="#FFFFFF" strokeWidth={1.8} />
                      <Text style={[type.caption, styles.white]}>{fileSizeLabel(file.sizeBytes)}</Text>
                    </View>
                  </View>
                ) : (
                  <AuthImage conversationId={conversationId} messageId={message.id} mediaId={file.mediaId} local={local(file)} token={token} renewToken={renewToken} />
                )}
                {covered ? <View style={styles.more}><Text style={[type.title, styles.white]}>+{more}</Text></View> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {documents.map((file, i) => (
        <Pressable key={`${file.mediaId}-${i}`} onPress={() => { if (sent) onOpen({ kind: 'document', messageId: message.id, file }); }} disabled={!sent}
          accessibilityRole="button" accessibilityLabel={`PDF document ${file.fileName}, ${fileSizeLabel(file.sizeBytes)}`} accessibilityHint={sent ? 'Opens it' : undefined}
          accessibilityState={{ busy: opening === file.mediaId }} style={({ pressed }) => [styles.doc, { backgroundColor: t.subtle }, pressed && { opacity: 0.8 }]}>
          <View style={styles.pdf}><Icon name="doc" size={20} color="#FFFFFF" strokeWidth={1.9} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{file.fileName || 'Document'}</Text>
            <Text style={[type.caption, { color: t.secondary }]}>{opening === file.mediaId ? 'Opening…' : ['PDF', fileSizeLabel(file.sizeBytes)].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
      ))}

      {location ? <PlaceCard place={location} enabled={sent} /> : null}

      {outgoing ? <OutgoingRow outgoing={outgoing} onRetry={() => onRetry(message.id)} onRemove={() => onRemove(message.id)} /> : null}
    </View>
  );
}

/** A photo read through the chat's authenticated route (or from this phone, for one it sent), cached by its media id. */
function AuthImage({ conversationId, messageId, mediaId, local, token, renewToken }: {
  conversationId: string; messageId: string; mediaId: string; local: string | null; token: string | null; renewToken: (used: string | null) => Promise<boolean>;
}) {
  const t = useTokens();
  const [fromPhone, setFromPhone] = useState(Boolean(local));
  const [failed, setFailed] = useState(false);
  const [renewed, setRenewed] = useState(false);
  // A newer session (renewed for this photo or another one) gets a refused photo one more try.
  useEffect(() => { setFailed(false); setRenewed(false); }, [token]);
  if (failed || (!fromPhone && !token)) {
    return <View style={[styles.fill, styles.placeholder, { backgroundColor: t.sunken }]}>{failed ? <Icon name="image" size={28} color={t.tertiary} /> : null}</View>;
  }
  // Kept in memory only, never on disk: Keystone checks every read, so a photo it would refuse now is never shown from an old copy.
  const source = fromPhone && local ? { uri: local }
    : { uri: attachmentUrl(conversationId, messageId, mediaId), headers: { Authorization: `Bearer ${token}` }, cacheKey: mediaId };
  return (
    <Image source={source} style={styles.fill} contentFit="cover" cachePolicy="memory" recyclingKey={mediaId} transition={120}
      onError={() => {
        if (fromPhone) { setFromPhone(false); return; }
        // A refused photo is tried once more with a fresh session (the old one may have expired).
        if (!renewed) { setRenewed(true); void renewToken(token).then(changed => { if (!changed) setFailed(true); }); return; }
        setFailed(true);
      }} />
  );
}

/** Opens a place in Google Maps (the app if installed, otherwise the website). */
function openInMaps(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('That didn’t open', 'Please try again.'));
}

/** A shared place, WhatsApp style but without a map: a pin, its name and address (or "Current location" and how accurate it is), and Google Maps. */
function PlaceCard({ place, enabled }: { place: PlacePayload; enabled: boolean }) {
  const t = useTokens();
  const lines = locationLines(place);
  return (
    <View style={[styles.place, { backgroundColor: t.subtle }]}>
      <Pressable onPress={() => { if (enabled) openInMaps(mapsSearchUrl(place)); }} disabled={!enabled} accessibilityRole="button"
        accessibilityLabel={`Location: ${[lines.title, lines.detail].filter(Boolean).join(', ')}`} accessibilityHint={enabled ? 'Opens it in Google Maps' : undefined}
        style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
        <View style={[styles.pinArea, { backgroundColor: t.tint }]}><Icon name="pin" size={34} color={t.link} strokeWidth={1.8} /></View>
        <View style={styles.placeText}>
          <Text numberOfLines={2} style={[type.sub, { color: t.ink, fontWeight: '600' }]}>{lines.title}</Text>
          {lines.detail ? <Text numberOfLines={2} style={[type.caption, { color: t.secondary }]}>{lines.detail}</Text> : null}
        </View>
      </Pressable>
      <View style={[styles.placeActions, { borderTopColor: t.separator }]}>
        <Pressable onPress={() => openInMaps(mapsSearchUrl(place))} disabled={!enabled} accessibilityRole="button" accessibilityLabel="Open in Google Maps"
          accessibilityState={{ disabled: !enabled }} style={({ pressed }) => [styles.placeAction, { opacity: enabled ? 1 : 0.5 }, pressed && { backgroundColor: t.press }]}>
          <Text style={[type.buttonSm, { color: t.link }]}>Open in Google Maps</Text>
        </Pressable>
        <Pressable onPress={() => openInMaps(directionsUrl(place))} disabled={!enabled} accessibilityRole="button" accessibilityLabel="Directions"
          accessibilityState={{ disabled: !enabled }} style={({ pressed }) => [styles.placeAction, { opacity: enabled ? 1 : 0.5 }, pressed && { backgroundColor: t.press }]}>
          <Text style={[type.buttonSm, { color: t.link }]}>Directions</Text>
        </Pressable>
      </View>
    </View>
  );
}

function OutgoingRow({ outgoing, onRetry, onRemove }: { outgoing: OutgoingView; onRetry: () => void; onRemove: () => void }) {
  const t = useTokens();
  const status = outgoingStatus(outgoing);
  if (outgoing.state !== 'failed') {
    return <View style={styles.progress}><Text style={[type.caption, { color: t.secondary }]}>{status}</Text><ProgressBar label={status} /></View>;
  }
  return (
    <View style={styles.failed} accessibilityLiveRegion="polite">
      <Text style={[type.caption, { color: t.danger }]}>{status}</Text>
      <View style={styles.failedActions}>
        <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Tap to retry" hitSlop={6} style={({ pressed }) => [styles.action, pressed && { backgroundColor: t.press }]}>
          <Icon name="refresh" size={16} color={t.link} strokeWidth={2} />
          <Text style={[type.buttonSm, { color: t.link }]}>Tap to retry</Text>
        </Pressable>
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel="Remove this message" hitSlop={6} style={({ pressed }) => [styles.action, pressed && { backgroundColor: t.press }]}>
          <Text style={[type.buttonSm, { color: t.danger }]}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The media reach to 3 points from the bubble's edge, as in WhatsApp.
  wrap: { width: MEDIA_WIDTH, marginHorizontal: -6, marginTop: -2, gap: GAP },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 8, overflow: 'hidden' },
  fill: { flex: 1, alignSelf: 'stretch' },
  white: { color: '#FFFFFF' },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  video: { backgroundColor: '#1D2124', alignItems: 'center', justifyContent: 'center' },
  play: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  videoInfo: { position: 'absolute', left: 8, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  more: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 8, minHeight: 60 },
  pdf: { width: 38, height: 44, borderRadius: 6, backgroundColor: '#D93B30', alignItems: 'center', justifyContent: 'center' },
  place: { borderRadius: 8, overflow: 'hidden' },
  pinArea: { width: MEDIA_WIDTH, height: 96, alignItems: 'center', justifyContent: 'center' },
  placeText: { paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  placeActions: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  placeAction: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  progress: { gap: 6, paddingHorizontal: 6, paddingTop: 4 },
  failed: { gap: 4, paddingHorizontal: 6, paddingTop: 4 },
  failedActions: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 8, borderRadius: 18 },
});
