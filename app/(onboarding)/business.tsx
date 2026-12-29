import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Text, View } from 'react-native';
import { Loading } from '@/components/common/UI';
import { Banner, Button, Cell, Field, Group, Screen, Tag, type, useTokens } from '@/ui';
import { useAuth } from '@/providers/AuthProvider';
import { ApiError, friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';
import { providerVerification, type VerificationDocument } from '@/services/provider-verification';
import {
  ABOUT_MAX, BUSINESS_DOCUMENT_AFTER_YEARS, NAME_MAX, businessDetailsChanges, businessDetailsProblems, businessDetailsValid, businessDocumentMissing, needsBusinessDocument, parseYears,
} from '@/services/business-details.mjs';

type Saved = { name: string; about: string | null | undefined; years: number | null | undefined };
/** A verified business name is locked: its change is never sent with the other details (XAPP-0009). */
const withoutName = (changes: ReturnType<typeof businessDetailsChanges>) => { const rest = { ...changes }; delete rest.businessName; return rest; };

/**
 * Business details (v2): business name, what you do and years of experience, all required. Problems show under each field once it was
 * left, Save is enabled only when something changed and everything is valid, and saving goes straight back to the setup checklist,
 * which then shows this step as done. With more than 3 years of experience a business document is required too: the form says so as
 * soon as the number is typed, and saving continues to the upload until one has been sent.
 */
export default function Business() {
  const t = useTokens();
  const { user } = useAuth();
  const [providerId, setProviderId] = useState('');
  const [saved, setSaved] = useState<Saved>({ name: '', about: undefined, years: undefined });
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [years, setYears] = useState('');
  const [touched, setTouched] = useState<{ name?: boolean; about?: boolean; years?: boolean }>({});
  // The documents sent so far; null while they load or when they could not be read (then nothing is said to be missing).
  const [records, setRecords] = useState<VerificationDocument[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // A verified business: the name is read-only, and changing it is a request to Keystone's team.
  const [locked, setLocked] = useState(false);
  const savingRef = useRef(false);
  const ownerRef = useRef(user?.id);
  ownerRef.current = user?.id;

  useEffect(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) { setLoading(false); setError('Sign in as a partner to update your business details.'); return () => controller.abort(); }
    setLoading(true); setError('');
    // The form opens only once both are known, so a verified name is never editable for a moment and then locked over unsaved text.
    // If the status cannot be read, the name stays editable here; Keystone still refuses a locked change (BUSINESS_NAME_LOCKED).
    Promise.all([providerProfile.mine(controller.signal), providerProfile.verificationStatus(controller.signal).catch(() => null)]).then(([profile, status]) => {
      if (controller.signal.aborted || ownerRef.current !== owner) return;
      setLocked(status === 'VERIFIED');
      setProviderId(profile.id);
      setSaved({ name: profile.businessName, about: profile.description, years: profile.yearsInBusiness });
      setName(profile.businessName);
      setAbout(profile.description ?? '');
      setYears(typeof profile.yearsInBusiness === 'number' ? String(profile.yearsInBusiness) : '');
      providerVerification.records(profile.id, controller.signal)
        .then(rows => { if (!controller.signal.aborted && ownerRef.current === owner) setRecords(rows); }).catch(() => undefined);
    }).catch(cause => {
      if (!controller.signal.aborted && ownerRef.current === owner) setError(friendlyError(cause));
    }).finally(() => { if (!controller.signal.aborted && ownerRef.current === owner) setLoading(false); });
    return () => controller.abort();
  }, [user?.id]);

  const input = { name, about, years };
  const problems = businessDetailsProblems(input);
  const allChanges = businessDetailsChanges(saved, input);
  const changes = locked ? withoutName(allChanges) : allChanges;
  const changed = Object.keys(changes).length > 0;
  const valid = businessDetailsValid(input);
  const parsed = parseYears(years);
  const typedYears = parsed.ok ? parsed.years : null;
  const documentNeeded = needsBusinessDocument(typedYears);
  const documentMissing = businessDocumentMissing(typedYears, records);
  const uploadHref = '/(onboarding)/media?purpose=verification' as never;

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(onboarding)'));
  const leave = () => {
    if (!changed || saving) { if (!saving) goBack(); return; }
    Alert.alert('Discard unsaved changes?', 'Your business details have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: goBack },
    ]);
  };
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (!changed) return false; leave(); return true; });
    return () => listener.remove();
  }, [changed, saving]);

  const save = async () => {
    setTouched({ name: true, about: true, years: true });
    if (savingRef.current || !providerId || !valid || !changed) return;
    savingRef.current = true; setSaving(true); setError('');
    try {
      const result = await providerProfile.save(providerId, changes);
      if (result.id !== providerId || ownerRef.current !== user?.id) throw new Error('Your account changed while saving. Open Business details again and check them.');
      setSaved({
        name: changes.businessName ?? saved.name,
        about: changes.description ?? saved.about,
        years: changes.yearsInBusiness ?? saved.years,
      });
      // The required document comes next, in place of this screen, so Back from it lands where this form was opened.
      if (documentMissing) { router.replace(uploadHref); return; }
      goBack();
    } catch (cause) {
      if (cause instanceof ApiError && cause.reason === 'BUSINESS_NAME_LOCKED') {
        // Verified since this screen opened: the name is locked now, and the rest of the details can still be saved.
        setLocked(true); setName(saved.name); setError(cause.message);
      } else setError(friendlyError(cause));
    }
    finally { savingRef.current = false; setSaving(false); }
  };

  if (loading) return <Loading variant="form" label="Loading your business details…" />;
  const show = (field: 'name' | 'about' | 'years') => (touched[field] ? problems[field] ?? undefined : undefined);

  return <Screen
    header={{ kind: 'back', backLabel: 'Setup', onBack: leave, title: 'Business details', sub: 'Customers see this on your profile.' }}
    // Already saved with the document still missing: the button goes to the upload instead of sitting greyed out.
    footer={documentMissing && valid && !changed
      ? <Button label="Upload business document" icon="upload" onPress={() => router.replace(uploadHref)} />
      : <Button label={saving ? 'Saving…' : documentMissing ? 'Save and add document' : 'Save'} busy={saving} disabled={!providerId || saving || !changed || !valid} onPress={() => void save()} />}
  >
    {error ? <Banner tone="bad" icon="alert" title="Your details weren’t saved">{error}</Banner> : null}
    <Field testID="business-name" label="Business name" value={name} editable={!saving && !locked} maxLength={NAME_MAX} autoCapitalize="words" returnKeyType="next"
      placeholder="The Bloom Studio" error={show('name')}
      hint={locked ? 'Verified, so your name is locked. Request a change and our team will review it.' : undefined}
      onChangeText={value => { setName(value); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, name: true }))} />
    {locked ? <View style={{ marginTop: 12 }}>
      <Button testID="business-request-name-change" label="Request a name change" variant="secondary" icon="edit" onPress={() => router.push('/(onboarding)/name-change' as never)} />
    </View> : null}
    <Field label="What you do" value={about} editable={!saving} maxLength={ABOUT_MAX} multiline
      placeholder="Fresh-flower decor for weddings and family functions across Bengaluru. Marigold and jasmine work is our speciality."
      hint={`${about.length} of ${ABOUT_MAX} characters. Say what you offer, where, and what you’re known for.`} error={show('about')}
      onChangeText={value => { setAbout(value); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, about: true }))} />
    <Field label="Years of experience" value={years} editable={!saving} keyboardType="number-pad" maxLength={3}
      placeholder="7" hint="This goes up by 1 every year on its own." error={show('years')}
      onChangeText={value => { setYears(value.replace(/[^\d]/g, '')); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, years: true }))} />
    {documentNeeded ? <View style={{ marginTop: 16, marginBottom: 12 }}>
      <Group>
        <Cell icon="doc" tone={documentMissing ? 'warn' : 'ok'} title="Business document"
          sub={documentMissing ? 'Business registration or GST certificate' : records ? 'Sent to Keystone' : 'Business registration or GST certificate'}
          trailing={records ? <Tag label={documentMissing ? 'Required' : 'Added'} tone={documentMissing ? 'warn' : 'ok'} /> : undefined} />
      </Group>
      <Text style={[type.foot, { color: t.secondary, marginTop: 8 }]}>
        Required with more than {BUSINESS_DOCUMENT_AFTER_YEARS} years of experience.{documentMissing ? ' You can add it right after saving.' : ''}
      </Text>
    </View> : null}
    <Text style={[type.foot, { color: t.secondary, marginTop: 4 }]}>
      Saving this form does not verify or publish your business. Customers see your profile once Keystone has approved your documents.
    </Text>
  </Screen>;
}
