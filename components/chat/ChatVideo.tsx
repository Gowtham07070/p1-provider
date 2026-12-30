import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type } from '@/ui';

type VideoModule = typeof import('expo-video');
/** expo-video, when this build of the app has it (one made before it was added does not, and its chats must still open). */
const Video: VideoModule | null = (() => { try { return require('expo-video') as VideoModule; } catch { return null; } })();

export type VideoSource = { uri: string; headers?: Record<string, string> };
type Props = { source: VideoSource; autoPlay?: boolean; onFailed?: () => void; style?: StyleProp<ViewStyle> };

/** A video with the phone's own controls (play, pause, the timeline, full screen). `onFailed` is told once if it cannot be played. */
function Player({ source, autoPlay = false, onFailed, style }: Props) {
  const { useVideoPlayer, VideoView } = Video!;
  const player = useVideoPlayer(source, created => { if (autoPlay) created.play(); });
  const failed = useRef(onFailed);
  failed.current = onFailed;
  useEffect(() => {
    let told = false;
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error' && !told) { told = true; failed.current?.(); }
    });
    return () => subscription.remove();
  }, [player]);
  return <VideoView player={player} style={style ?? styles.fill} nativeControls contentFit="contain" />;
}

function Unavailable({ style }: Props) {
  return (
    <View style={[style ?? styles.fill, styles.unavailable]} accessibilityRole="text">
      <Icon name="video" size={34} color="#FFFFFF" strokeWidth={1.6} />
      <Text style={[type.sub, styles.note]}>Update Keystone Partner to play videos here.</Text>
    </View>
  );
}

/** The chat's video player: the real one, or a note to update the app in a build without it. */
export const ChatVideo = Video ? Player : Unavailable;

const styles = StyleSheet.create({
  fill: { flex: 1, alignSelf: 'stretch' },
  unavailable: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  note: { color: '#FFFFFF', textAlign: 'center' },
});
