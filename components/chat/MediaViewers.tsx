import { Image } from 'expo-image';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { attachmentUrl, downloadAttachment, localCopy } from '@/services/chat-media';
import type { ChatAttachment } from '@/services/partner-messaging';
import { Icon, type, useTokens } from '@/ui';
import { ChatVideo, type VideoSource } from './ChatVideo';

/** The top bar of a full-screen viewer: close, and what is being looked at. */
function ViewerTop({ title, detail, onClose, dark = true }: { title: string; detail?: string; onClose: () => void; dark?: boolean }) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const ink = dark ? '#FFFFFF' : t.ink;
  return (
    <View style={[styles.top, { paddingTop: insets.top + 6 }, !dark && { backgroundColor: t.surface, borderBottomColor: t.separator, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={styles.round}>
        <Icon name={dark ? 'x' : 'back'} size={24} color={dark ? '#FFFFFF' : t.link} strokeWidth={2.2} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[type.bodyStrong, { color: ink }]}>{title}</Text>
        {detail ? <Text numberOfLines={1} style={[type.foot, { color: dark ? '#C9CDD0' : t.secondary }]}>{detail}</Text> : null}
      </View>
    </View>
  );
}

/**
 * A message's photos full screen, WhatsApp style: swipe between them, the caption under them, close at the top. Each is read through the
 * chat's own authenticated route (or the copy on this phone, for a photo it sent).
 */
export function ImageViewer({ conversationId, messageId, images, start, caption, title, token, renewToken, onClose }: {
  conversationId: string; messageId: string; images: ChatAttachment[]; start: number; caption?: string | null; title: string; token: string | null;
  /** A refused photo renews the session (it may have expired); the newer token then loads it again. */
  renewToken: (used: string | null) => Promise<boolean>; onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.fill, styles.black]}>
        <ViewerTop title={title} detail={images.length > 1 ? `${index + 1} of ${images.length}` : undefined} onClose={onClose} />
        <FlatList
          style={styles.fill} data={images} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={item => item.mediaId}
          initialScrollIndex={start} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={event => setIndex(Math.max(0, Math.min(images.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))))}
          renderItem={({ item, index: i }) => {
            const local = localCopy(item.mediaId);
            return (
              <View style={{ width, height: '100%' }}>
                <Image source={local ? { uri: local } : { uri: attachmentUrl(conversationId, messageId, item.mediaId), headers, cacheKey: item.mediaId }}
                  cachePolicy="memory" contentFit="contain" style={styles.fill} accessibilityLabel={`Photo ${i + 1} of ${images.length}`}
                  onError={() => { if (!local) void renewToken(token); }} />
              </View>
            );
          }}
        />
        {caption?.trim() ? <Text style={[type.body, styles.caption, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>{caption.trim()}</Text>
          : <View style={{ height: Math.max(insets.bottom, 12) }} />}
      </View>
    </Modal>
  );
}

/**
 * A video full screen with the phone's own controls. It streams from the chat's authenticated route; if it cannot be streamed, it is
 * downloaded once (into the cache) and played from the phone.
 */
export function VideoViewer({ conversationId, messageId, video, title, token, onClose }: {
  conversationId: string; messageId: string; video: ChatAttachment; title: string; token: string | null; onClose: () => void;
}) {
  const remote: VideoSource = { uri: attachmentUrl(conversationId, messageId, video.mediaId), headers: token ? { Authorization: `Bearer ${token}` } : undefined };
  const [source, setSource] = useState<VideoSource | null>(() => { const local = localCopy(video.mediaId); return local ? { uri: local } : remote; });
  const [note, setNote] = useState('');
  const fallBack = () => {
    // Already playing from the phone: nothing else to try.
    if (source?.uri.startsWith('file:')) { setNote('This video can’t be played.'); return; }
    setSource(null); setNote('Loading the video…');
    void downloadAttachment(conversationId, messageId, video)
      .then(saved => { setSource({ uri: saved.uri }); setNote(''); })
      .catch(cause => setNote(cause instanceof Error ? cause.message : 'This video didn’t load.'));
  };
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.fill, styles.black]}>
        <ViewerTop title={title} detail="Video" onClose={onClose} />
        <View style={styles.fill}>
          {source ? <ChatVideo key={source.uri} source={source} autoPlay onFailed={fallBack} /> : null}
          {note ? <View pointerEvents="none" style={styles.note}><Text accessibilityLiveRegion="polite" style={[type.sub, styles.noteText]}>{note}</Text></View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  black: { backgroundColor: '#000000' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  caption: { color: '#FFFFFF', paddingHorizontal: 16, paddingTop: 12, textAlign: 'center' },
  note: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  noteText: { color: '#FFFFFF', textAlign: 'center' },
});
