import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { phoneApi } from '@/services/phone-api';
import { phoneStatusView, type PhoneStatus as Status } from '@/services/phone.mjs';
import { Button, Cell, Group, SectionHeading, Tag } from '@/ui';

/**
 * The phone number on the Business tab, with whether it is confirmed and how. While SMS codes are not live, an unconfirmed number says that
 * Keystone's team will call to confirm it; once they are, "Confirm by SMS" opens the code step. Shows nothing when the status cannot be read
 * (for example a backend without /auth/phone yet).
 */
export function PhoneStatus({ userId }: { userId?: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  useFocusEffect(useCallback(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    phoneApi.status(controller.signal)
      .then(next => { if (!controller.signal.aborted) setStatus(next); })
      .catch(() => { if (!controller.signal.aborted) setStatus(null); });
    return () => controller.abort();
  }, [userId]));

  const view = phoneStatusView(status);
  if (!view) return null;
  return (
    <>
      <SectionHeading title="Phone number" />
      <Group>
        <Cell icon="phone" tone={view.tone} title={view.title} sub={view.sub} trailing={<Tag label={view.tag} tone={view.tone} />} />
        <Cell icon="edit" title="Change phone number" sub="Needs your password" chevron onPress={() => router.push('/(onboarding)/phone?mode=change' as never)} />
      </Group>
      {view.action === 'confirm' ? (
        <View style={{ marginTop: 10 }}>
          <Button testID="phone-status-confirm" label="Confirm by SMS" variant="secondary" icon="phone" onPress={() => router.push('/(onboarding)/phone?mode=confirm' as never)} />
        </View>
      ) : null}
    </>
  );
}
