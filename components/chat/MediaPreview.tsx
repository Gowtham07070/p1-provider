import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { MAX_ATTACHMENTS, MAX_CAPTION, durationLabel, fileSizeLabel, type PickedChatFile } from '@/services/chat-media.mjs';
import { keyboardBehavior } from '@/ui/keyboard';
import { Icon, type, useTokens } from '@/ui';
import { ChatVideo } from './ChatVideo';

type Props = {
  files: PickedChatFile[];
  /** Who the chat is with, shown at the top as in WhatsApp ("To Meera Iyer"). */
  title: string;
  onClose: () => void;
  /** Sends the files left in the preview, with the caption as the message's text. */
  onSend: (files: PickedChatFile[], caption: string) => void;
  /** Opens the gallery again for more, while fewer than five are chosen. */
  onAddMore?: () => void;
  onRemove: (index: number) => void;
};

/**
 * The full-screen look at chosen photos and videos before they are sent, WhatsApp style: the one selected large (a video plays with its own
 * controls), a strip of the others to switch between, one can be taken out, a caption box, and Send. Everything goes as one message.
 */
export function MediaPreview({ files, title, onClose, onSend, onAddMore, onRemove }: Props) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState(0);
  const [caption, setCaption] = useState('');
  /** Sent already: a quick second tap on Send never sends the same photos and videos twice. */
  const sentOnce = useRef(false);
  const index = Math.min(selected, Math.max(0, files.length - 1));
  const current = files[index];
  const send = () => {
    if (!files.length || sentOnce.current) return;
    sentOnce.current = true;
    onSend(files, caption.trim());
  };
  const removeCurrent = () => { onRemove(index); setSelected(Math.max(0, index - 1)); };
  const info = current?.kind === 'VIDEO' ? [durationLabel(current.durationMs), fileSizeLabel(current.size)].filter(Boolean).join(' · ') : '';
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={keyboardBehavior('modal')} style={[styles.fill, { backgroundColor: '#000000' }]}>
        <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel and go back to the chat" hitSlop={8} style={styles.round}>
            <Icon name="x" size={24} color="#FFFFFF" strokeWidth={2.2} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[type.bodyStrong, styles.light]}>{title}</Text>
            {files.length > 1 ? <Text style={[type.foot, styles.dim]}>{index + 1} of {files.length}</Text> : null}
          </View>
          {current ? (
            <Pressable onPress={removeCurrent} accessibilityRole="button" accessibilityLabel={current.kind === 'VIDEO' ? 'Remove this video' : 'Remove this photo'} hitSlop={8} style={styles.round}>
              <Icon name="trash" size={22} color="#FFFFFF" strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.stage}>
          {current?.kind === 'VIDEO' ? (
            <ChatVideo key={current.uri} source={{ uri: current.uri }} />
          ) : current ? (
            <Image source={{ uri: current.uri }} style={styles.fill} contentFit="contain" accessibilityLabel="The photo to send" />
          ) : null}
        </View>
        {info ? <Text style={[type.foot, styles.dim, styles.info]}>{info}</Text> : null}

        {files.length > 1 || onAddMore ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} keyboardShouldPersistTaps="handled">
            {files.map((file, i) => (
              <Pressable key={file.uri} onPress={() => setSelected(i)} accessibilityRole="button" accessibilityState={{ selected: i === index }}
                accessibilityLabel={`${file.kind === 'VIDEO' ? 'Video' : 'Photo'} ${i + 1} of ${files.length}`}
                style={[styles.thumb, { borderColor: i === index ? t.link : 'transparent' }]}>
                {file.kind === 'VIDEO' ? (
                  <View style={[styles.fill, styles.videoThumb]}>
                    <Icon name="play" size={18} color="#FFFFFF" filled />
                    {file.durationMs ? <Text style={[type.caption, styles.light]}>{durationLabel(file.durationMs)}</Text> : null}
                  </View>
                ) : <Image source={{ uri: file.uri }} style={styles.fill} contentFit="cover" />}
              </Pressable>
            ))}
            {onAddMore && files.length < MAX_ATTACHMENTS ? (
              <Pressable onPress={onAddMore} accessibilityRole="button" accessibilityLabel="Add more photos or videos" style={[styles.thumb, styles.add]}>
                <Icon name="plus" size={24} color="#FFFFFF" strokeWidth={2} />
              </Pressable>
            ) : null}
          </ScrollView>
        ) : null}

        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={styles.captionPill}>
            <TextInput accessibilityLabel="Caption" value={caption} onChangeText={setCaption} maxLength={MAX_CAPTION} multiline
              placeholder="Add a caption…" placeholderTextColor="#A9ADB0" style={styles.caption} />
          </View>
          <Pressable onPress={send} disabled={!files.length} accessibilityRole="button"
            accessibilityLabel={files.length > 1 ? `Send ${files.length} items` : 'Send'} accessibilityState={{ disabled: !files.length }}
            style={({ pressed }) => [styles.send, { backgroundColor: t.link, opacity: pressed ? 0.85 : 1 }]}>
            <Svg width={22} height={22} viewBox="0 0 24 24" style={{ marginLeft: 3 }}><Path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.1 15.5 12 3.4 13.9z" fill={t.onLink} /></Svg>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  light: { color: '#FFFFFF' },
  dim: { color: '#C9CDD0' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1, justifyContent: 'center' },
  info: { textAlign: 'center', paddingTop: 6 },
  strip: { gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  thumb: { width: 56, height: 56, borderRadius: 8, borderWidth: 2, overflow: 'hidden' },
  videoThumb: { backgroundColor: '#2A2E31', alignItems: 'center', justifyContent: 'center', gap: 2 },
  add: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#2A2E31', borderColor: '#4A4F53' },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 8, paddingTop: 6 },
  captionPill: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: '#1F2326', justifyContent: 'center', paddingHorizontal: 16 },
  caption: { color: '#FFFFFF', fontSize: 16, lineHeight: 21, maxHeight: 110, paddingTop: Platform.OS === 'ios' ? 13 : 10, paddingBottom: Platform.OS === 'ios' ? 13 : 10, includeFontPadding: false },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
