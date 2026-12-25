import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, Cell, Group, SectionHeading, Tag, type, useTokens } from '@/ui';
import { providerChangeRequests } from '@/services/provider-change-requests';
import {
  CHANGE_TYPE_LABEL, canCancelChange, changeListError, changeRequestErrorMessage, changeRequestNote, changeRequestTitle, changeStatusView, requestDate,
  type ChangeRequestView,
} from '@/services/change-requests.mjs';

/**
 * The partner's requests to change the business name or bank account, and what Keystone's team decided (XAPP-0009). Shows nothing until
 * there is a request to show, and says nothing when the list cannot be read before anything was shown (for example a backend without the
 * endpoint yet). A request still waiting for a decision can be cancelled, unless an approval is being applied right now.
 */
export function ChangeRequests() {
  const t = useTokens();
  const [requests, setRequests] = useState<ChangeRequestView[]>([]);
  const [error, setError] = useState<{ message: string; retry: boolean } | null>(null);
  const [busyId, setBusyId] = useState('');
  const [reload, setReload] = useState(0);
  const shownRef = useRef(false);
  const cancellingRef = useRef(false);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    providerChangeRequests.list(controller.signal)
      .then(rows => { if (!controller.signal.aborted) { setRequests(rows); setError(null); shownRef.current = rows.length > 0; } })
      .catch(cause => { if (!controller.signal.aborted) setError(changeListError(cause, shownRef.current)); });
    return () => controller.abort();
  }, [reload]));

  const cancel = (request: ChangeRequestView) => {
    if (cancellingRef.current) return;
    cancellingRef.current = true;
    const release = () => { cancellingRef.current = false; };
    Alert.alert('Cancel this request?', 'Our team will not look at it.', [
      { text: 'Keep it', style: 'cancel', onPress: release },
      { text: 'Cancel request', style: 'destructive', onPress: () => void (async () => {
        setBusyId(request.id); setError(null);
        try {
          const updated = await providerChangeRequests.cancel(request.id);
          setRequests(rows => rows.map(row => (row.id === request.id ? { ...row, ...updated } : row)));
        } catch (cause) {
          setError({ message: changeRequestErrorMessage(cause, 'We couldn’t cancel the request. Check your connection and try again.'), retry: false });
          // The request may have been decided meanwhile: show what Keystone holds now.
          providerChangeRequests.list().then(setRequests).catch(() => undefined);
        } finally { release(); setBusyId(''); }
      })() },
    ], { cancelable: true, onDismiss: release });
  };

  if (!requests.length) return null;
  return (
    <>
      <SectionHeading title="Requests" trailing={String(requests.length)} />
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Text style={[type.foot, { color: t.danger, flex: 1 }]}>{error.message}</Text>
          {error.retry ? <Button label="Try again" variant="ghost" size="sm" block={false} onPress={() => { setError(null); setReload(n => n + 1); }} /> : null}
        </View>
      ) : null}
      <Group>
        {requests.map(request => {
          const status = changeStatusView(request);
          const note = changeRequestNote(request);
          const date = requestDate(request.requestedAt);
          return (
            <View key={request.id} style={{ paddingBottom: 4 }}>
              <Cell icon={request.type === 'BANK_ACCOUNT' ? 'wallet' : 'edit'} tone={status.tone} title={changeRequestTitle(request)}
                sub={`${CHANGE_TYPE_LABEL[request.type] ?? 'Change'}${date ? ` · requested ${date}` : ''}`}
                trailing={<Tag label={status.label} tone={status.tone} />} />
              {note ? <Text style={[type.foot, { color: status.tone === 'bad' || request.applyFailureKind === 'REJECTED' ? t.danger : t.secondary, marginHorizontal: 16, marginBottom: 8 }]}>{note}</Text> : null}
              {canCancelChange(request) ? (
                <View style={{ alignItems: 'flex-start', marginHorizontal: 12, marginBottom: 8 }}>
                  <Button label="Cancel request" variant="ghost" block={false} size="sm" busy={busyId === request.id} disabled={!!busyId} onPress={() => cancel(request)} />
                </View>
              ) : null}
            </View>
          );
        })}
      </Group>
    </>
  );
}
