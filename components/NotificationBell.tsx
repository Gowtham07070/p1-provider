import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { badgeText } from '@/services/notification-view.mjs';
import { notifications } from '@/services/notifications';
import { IconButton, useTokens } from '@/ui';

const REFRESH_MS = 60_000;

/**
 * The bell in the Today header: the number of unread notifications, refreshed whenever the screen comes into view, every minute
 * while it stays in view, and when the app returns to the foreground. Opens the notifications list.
 */
export function NotificationBell({ filled }: { filled?: boolean } = {}) {
  const t = useTokens();
  const [unread, setUnread] = useState(0);

  useFocusEffect(useCallback(() => {
    let controller = new AbortController();
    const refresh = () => {
      controller.abort(); controller = new AbortController();
      notifications.unreadCount(controller.signal).then(setUnread).catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { controller.abort(); clearInterval(timer); foreground.remove(); };
  }, []));

  const badge = badgeText(unread);
  return (
    <View>
      <IconButton icon="bell" filled={filled} label={badge ? `Notifications, ${unread} unread` : 'Notifications'} onPress={() => router.push('/notifications' as never)} />
      {badge ? (
        <View pointerEvents="none" style={[styles.badge, { backgroundColor: t.danger, borderColor: t.foundation }]}>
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
