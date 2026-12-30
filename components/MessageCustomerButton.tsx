import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { friendlyError } from '@/services/api';
import { chats } from '@/services/client';
import { Banner, Button } from '@/ui';

/**
 * "Message the customer": opens this vendor's one chat with the customer of a request, quotation or booking, any time (before a quote or a
 * booking too). Keystone keeps phone numbers, emails and links out of it until a booking is paid. One open at a time; a failure is said here.
 */
export function MessageCustomerButton({ target, label = 'Message the customer' }: { target: { requestId?: string; quotationId?: string; bookingId?: string }; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opening = useRef(false);
  const open = async () => {
    if (opening.current) return;
    opening.current = true; setBusy(true); setError('');
    try {
      const chat = await chats.openDirect(target);
      if (!chat?.id) throw new Error('Keystone did not confirm the chat with this customer.');
      router.push(`/conversations/${encodeURIComponent(chat.id)}` as never);
    } catch (cause) { setError(friendlyError(cause)); }
    finally { opening.current = false; setBusy(false); }
  };
  return (
    <View style={{ gap: 8, marginTop: 20 }}>
      {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}
      <Button label={busy ? 'Opening chat…' : label} variant="secondary" icon="chat" busy={busy} disabled={busy} onPress={() => void open()} />
    </View>
  );
}
