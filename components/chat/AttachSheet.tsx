import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet, Icon, type, useTokens, type IconName } from '@/ui';

export type AttachChoice = 'document' | 'camera' | 'gallery' | 'location';

/** WhatsApp's attach tiles: each its own colour, the label under it. */
const TILES: ReadonlyArray<{ key: AttachChoice; label: string; icon: IconName; color: string; hint: string }> = [
  { key: 'document', label: 'Document', icon: 'doc', color: '#7F66FF', hint: 'Choose a PDF to send' },
  { key: 'camera', label: 'Camera', icon: 'camera', color: '#E0336B', hint: 'Take a photo or a video of up to 2 minutes' },
  { key: 'gallery', label: 'Gallery', icon: 'image', color: '#1F78D1', hint: 'Choose up to 5 photos or videos' },
  { key: 'location', label: 'Location', icon: 'location', color: '#16955A', hint: 'Send where you are or a place you search for' },
];

/**
 * The paperclip's sheet: Document, Camera, Gallery and Location. `onChoose` gets the choice once the sheet has slid away (its window is
 * still on screen then: the chat opens the picker, the camera or the place picker only after `onClosed` has taken the sheet away).
 */
export function AttachSheet({ onClosed, onChoose }: { onClosed: () => void; onChoose: (choice: AttachChoice) => void }) {
  const t = useTokens();
  return (
    <BottomSheet closeLabel="Close the attach menu" onClosed={onClosed}>
      {dismiss => (
        <View style={styles.row}>
          {TILES.map(tile => (
            <Pressable key={tile.key} onPress={() => { dismiss(() => onChoose(tile.key)); }} accessibilityRole="button" accessibilityLabel={tile.label}
              accessibilityHint={tile.hint} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}>
              <View style={[styles.circle, { backgroundColor: tile.color }]}>
                <Icon name={tile.icon} size={26} color="#FFFFFF" strokeWidth={1.9} />
              </View>
              <Text style={[type.foot, { color: t.ink }]}>{tile.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 12, paddingBottom: 20 },
  tile: { alignItems: 'center', gap: 8, minWidth: 72, paddingVertical: 4 },
  circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
