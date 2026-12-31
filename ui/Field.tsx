import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Icon, type IconName } from './Icon';
import { type } from './tokens';
import { useTokens } from './useTokens';

type FieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  /** Shows the error ring without a message, when the message is shown elsewhere (a wrong password, said in the form's banner). */
  invalid?: boolean;
  prefix?: string;
  leadingIcon?: IconName;
  trailing?: ReactNode;
  /** Adds a show/hide control for passwords. */
  secureToggle?: boolean;
  /** Leaves the label off screen (it is still read out): for a search box whose placeholder and icon already say what it is. */
  hideLabel?: boolean;
  /** For a multiline field: how many lines tall it starts (default 4), so a short answer does not get a tall empty box. */
  lines?: number;
};

/** Labelled text field from the v2 design: focus ring, hint below, error replaces the hint. */
export const Field = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function Field({ label, hideLabel, lines, optional, hint, error, invalid, prefix, leadingIcon, trailing, secureToggle, secureTextEntry, onFocus, onBlur, ...input }, ref) {
  const t = useTokens();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const secure = secureToggle ? hidden : secureTextEntry;
  // At rest the box has a clear control edge (the same as chips), so every field is easy to see.
  const flagged = !!error || !!invalid;
  const ring = flagged ? t.danger : focused ? t.link : t.controlEdge;
  return (
    <View style={{ marginTop: hideLabel ? 0 : 16 }}>
      {hideLabel ? null : (
        <Text style={[type.sub, { color: t.ink, fontWeight: '600', marginBottom: 7, marginHorizontal: 2 }]}>
          {label}
          {optional ? <Text style={{ color: t.secondary, fontWeight: '400' }}> (optional)</Text> : null}
        </Text>
      )}
      <View style={[styles.box, { backgroundColor: t.surface, borderColor: ring, borderWidth: flagged || focused ? 2 : 1, paddingHorizontal: flagged || focused ? 13 : 14 }]}>
        {leadingIcon ? <Icon name={leadingIcon} size={20} color={t.tertiary} /> : null}
        {prefix ? <Text style={[styles.prefix, { color: t.secondary, borderRightColor: t.separator }]}>{prefix}</Text> : null}
        <TextInput
          ref={ref}
          keyboardAppearance={t.isDark ? 'dark' : 'light'}
          {...input}
          secureTextEntry={secure}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={t.tertiary}
          selectionColor={t.link}
          onFocus={e => { setFocused(true); onFocus?.(e); }}
          onBlur={e => { setFocused(false); onBlur?.(e); }}
          style={[styles.input, { color: t.ink }, input.multiline && styles.multi, input.multiline && lines ? { minHeight: lines * 24 + 24 } : null]}
        />
        {secureToggle ? (
          <Pressable onPress={() => setHidden(h => !h)} accessibilityRole="button" accessibilityLabel={hidden ? 'Show password' : 'Hide password'} hitSlop={8} style={styles.eye}>
            <Icon name="eye" size={20} color={t.tertiary} />
          </Pressable>
        ) : null}
        {trailing}
      </View>
      {error ? (
        <View accessibilityLiveRegion="polite" style={styles.hint}>
          <Icon name="alert" size={15} color={t.danger} />
          <Text style={[type.foot, { color: t.danger, flex: 1 }]}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={[type.foot, { color: t.secondary, marginTop: 7, marginHorizontal: 2 }]}>{hint}</Text>
      ) : null}
    </View>
  );
});

/** Six boxes showing a one-time code; the hidden TextInput receives the digits. */
export function OtpBoxes({ value, length = 6, onChange, autoFocus, testID }: { value: string; length?: number; onChange: (v: string) => void; autoFocus?: boolean; testID?: string }) {
  const t = useTokens();
  const [focused, setFocused] = useState(!!autoFocus);
  const digits = value.split('');
  return (
    <View style={{ marginTop: 22 }}>
      <View style={styles.otpRow} pointerEvents="none">
        {Array.from({ length }, (_, i) => {
          const current = focused && i === Math.min(digits.length, length - 1) && digits.length < length;
          return (
            <View key={i} style={[styles.otp, { backgroundColor: t.surface, borderColor: current ? t.link : t.separator, borderWidth: current ? 2 : 1 }]}>
              <Text style={[styles.otpText, { color: t.ink }]}>{digits[i] ?? ''}</Text>
              {current ? <View style={[styles.caret, { backgroundColor: t.link }]} /> : null}
            </View>
          );
        })}
      </View>
      <TextInput
        value={value}
        onChangeText={v => onChange(v.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={length}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={`Verification code, ${value.length} of ${length} digits entered`}
        testID={testID}
        caretHidden
        style={styles.otpInput}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14 },
  input: { flex: 1, minWidth: 0, fontSize: 17, paddingVertical: 14 },
  multi: { minHeight: 120, lineHeight: 24, textAlignVertical: 'top', alignSelf: 'stretch' },
  prefix: { fontSize: 17, paddingRight: 8, borderRightWidth: 1 },
  eye: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  hint: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 7, marginHorizontal: 2 },
  otpRow: { flexDirection: 'row', gap: 9 },
  otp: { flex: 1, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  otpText: { fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  caret: { position: 'absolute', width: 2, height: 26 },
  otpInput: { position: 'absolute', top: 0, left: 0, right: 0, height: 58, opacity: 0.02, color: 'transparent', backgroundColor: 'transparent', borderWidth: 0 },
});
