import { useEffect, useRef, type ComponentRef } from 'react';
import { Keyboard, type TextInput } from 'react-native';
import { SelectField } from '@/components/common/SelectField';
import { DECLINE_REASONS, OTHER_REASON } from '@/services/booking-view.mjs';
import { Field } from '@/ui';

/**
 * Why the partner is declining: a dropdown of common reasons, and a box to type in when they choose Other. `onTyping` is called once the
 * box has the keyboard, so the screen can bring the box and its Decline button above it.
 */
export function DeclineReason({ label = 'Reason, if you decline', reasons = DECLINE_REASONS, choice, onChoice, typed, onTyped, onTyping, disabled }: {
  label?: string; reasons?: typeof DECLINE_REASONS; choice: string; onChoice: (value: string) => void; typed: string; onTyped: (text: string) => void; onTyping?: () => void; disabled?: boolean;
}) {
  const other = choice === OTHER_REASON;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // The list is still closing when Other is chosen. Until it has gone (how long depends on the phone) Android ignores the box asking for the
  // keyboard, or takes it away again. So it asks until the box has had the keyboard for two checks in a row, then leaves it to the partner.
  const opened = useRef(other);
  const typing = useRef(onTyping);
  typing.current = onTyping;
  useEffect(() => {
    if (other === opened.current) return undefined;
    opened.current = other;
    if (!other) return undefined;
    let held = 0, tries = 0;
    const id = setInterval(() => {
      held = input.current?.isFocused() && Keyboard.isVisible() ? held + 1 : 0;
      if (held >= 2 || ++tries > 10) { clearInterval(id); if (held >= 2) typing.current?.(); return; }
      if (!input.current?.isFocused()) input.current?.focus();
      // Focused for a second with no keyboard: it ignores being asked again until it has let go.
      else if (!held && tries % 4 === 0) { input.current.blur(); input.current.focus(); }
    }, 250);
    return () => clearInterval(id);
  }, [other]);
  return <>
    <SelectField label={label} placeholder="Choose a reason" options={reasons} value={choice} onChange={onChoice} disabled={disabled} />
    {other ? <Field ref={input} label="Your reason" placeholder="Tell the customer why you can’t take it" value={typed} onChangeText={onTyped}
      multiline lines={2} maxLength={2000} editable={!disabled} onFocus={() => setTimeout(() => onTyping?.(), 350)} /> : null}
  </>;
}
