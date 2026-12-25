import { memo, useState } from 'react';
import { Image, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from '@/constants/theme';

/**
 * The tiles, made once by scripts/chat-wallpaper.mjs: a seamless 360-point square of WhatsApp-style event doodles, at 1×, 2× and 3×.
 * The app only lays them out; nothing is drawn at run time.
 */
const TILES = {
  light: require('../assets/chat/wallpaper-light.png'),
  dark: require('../assets/chat/wallpaper-dark.png'),
};
const TILE = 360;

/** The chat background's ground colour, also shown for the moment before the tile is decoded. Matches the tiles. */
export function chatWallpaperColors(scheme: 'light' | 'dark') {
  return { ground: scheme === 'dark' ? '#0D1112' : '#F3EEE6' };
}

/**
 * The event-style chat background, like WhatsApp's doodle wallpaper: the same tile laid edge to edge across the space. (Android
 * does not repeat an image by itself, so the tiles are placed here; the image is decoded once and shared by every copy.) Purely
 * decorative, and never takes a touch.
 */
export const ChatWallpaper = memo(function ChatWallpaper() {
  const { scheme } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.ceil(width / TILE) !== Math.ceil(size.width / TILE) || Math.ceil(height / TILE) !== Math.ceil(size.height / TILE)) setSize({ width, height });
  };
  const cols = Math.ceil(size.width / TILE), rows = Math.ceil(size.height / TILE);
  return (
    <View pointerEvents="none" onLayout={onLayout} style={[StyleSheet.absoluteFill, styles.clip, { backgroundColor: chatWallpaperColors(scheme).ground }]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: rows * cols }, (_, i) => (
        <Image key={i} source={TILES[scheme]} fadeDuration={0}
          style={{ position: 'absolute', left: (i % cols) * TILE, top: Math.floor(i / cols) * TILE, width: TILE, height: TILE }} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });
