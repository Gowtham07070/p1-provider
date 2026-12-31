import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { badgeText } from '@/services/notification-view.mjs';
import { unreadNotifications } from '@/services/notification-live';
import { IconButton, useTokens } from '@/ui';

/**
 * The bell in every tab header: the number of unread notifications. Every bell shows the same live count (services/notification-live.ts:
 * Keystone's socket keeps it current, and it is read again when the app returns to the foreground or a push arrives); coming into view
 * reads it once more. Opens the notifications list.
 */
export function NotificationBell({ filled }: { filled?: boolean } = {}) {
  const t = useTokens();
  const [unread, setUnread] = useState(unreadNotifications.get);
  useEffect(() => unreadNotifications.subscribe(setUnread), []);
  useFocusEffect(useCallback(() => { void unreadNotifications.refresh(); }, []));

  const badge = badgeText(unread);
  return (
    <View>
      <IconButton icon="bell" filled={filled} label={badge ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.push('/notifications' as never)} />
      {badge ? (
        <View pointerEvents="none" style={[styles.badge, { backgroundColor: t.badge, borderColor: t.foundation }]}>
          <Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>{badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', lineHeight: 12 },
});
