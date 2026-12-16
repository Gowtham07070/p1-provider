import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Text } from 'react-native';
import { Loading } from '@/components/common/UI';
import { Banner, Button, Field, Screen, type, useTokens } from '@/ui';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';
import {
  ABOUT_MAX, NAME_MAX, businessDetailsChanges, businessDetailsProblems, businessDetailsValid,
} from '@/services/business-details.mjs';

type Saved = { name: string; about: string | null | undefined; years: number | null | undefined };

/**
 * Business details (v2): business name, what you do and years in business. Problems show under each field once it was left,
 * Save is enabled only when something changed and everything is valid, and saving goes straight back to the setup checklist,
 * which then shows this step as done.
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const ownerRef = useRef(user?.id);
  ownerRef.current = user?.id;

  useEffect(() => {
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) { setLoading(false); setError('Sign in as a partner to update your business details.'); return () => controller.abort(); }
    setLoading(true); setError('');
    providerProfile.mine(controller.signal).then(profile => {
      if (controller.signal.aborted || ownerRef.current !== owner) return;
      setProviderId(profile.id);
      setSaved({ name: profile.businessName, about: profile.description, years: profile.yearsInBusiness });
      setName(profile.businessName);
      setAbout(profile.description ?? '');
      setYears(typeof profile.yearsInBusiness === 'number' ? String(profile.yearsInBusiness) : '');
    }).catch(cause => {
      if (!controller.signal.aborted && ownerRef.current === owner) setError(friendlyError(cause));
    }).finally(() => { if (!controller.signal.aborted && ownerRef.current === owner) setLoading(false); });
    return () => controller.abort();
  }, [user?.id]);

  const input = { name, about, years };
  const problems = businessDetailsProblems(input);
  const changes = businessDetailsChanges(saved, input);
  const changed = Object.keys(changes).length > 0;
  const valid = businessDetailsValid(input);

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
      goBack();
    } catch (cause) { setError(friendlyError(cause)); }
    finally { savingRef.current = false; setSaving(false); }
  };

  if (loading) return <Loading variant="form" label="Loading your business details…" />;
  const show = (field: 'name' | 'about' | 'years') => (touched[field] ? problems[field] ?? undefined : undefined);

  return <Screen
    header={{ kind: 'back', backLabel: 'Setup', onBack: leave, title: 'Business details', sub: 'Customers see this on your profile.' }}
    footer={<Button label={saving ? 'Saving…' : 'Save'} busy={saving} disabled={!providerId || saving || !changed || !valid} onPress={() => void save()} />}
  >
    {error ? <Banner tone="bad" icon="alert" title="Your details weren’t saved">{error}</Banner> : null}
    <Field label="Business name" value={name} editable={!saving} maxLength={NAME_MAX} autoCapitalize="words" returnKeyType="next"
      placeholder="The Bloom Studio" error={show('name')}
      onChangeText={value => { setName(value); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, name: true }))} />
    <Field label="What you do" value={about} editable={!saving} maxLength={ABOUT_MAX} multiline optional
      placeholder="Fresh-flower decor for weddings and family functions across Bengaluru. Marigold and jasmine work is our speciality."
      hint={`${about.length} of ${ABOUT_MAX} characters. Say what you offer, where, and what you’re known for.`} error={show('about')}
      onChangeText={value => { setAbout(value); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, about: true }))} />
    <Field label="Years in business" value={years} editable={!saving} keyboardType="number-pad" maxLength={3} optional
      placeholder="7" error={show('years')}
      onChangeText={value => { setYears(value.replace(/[^\d]/g, '')); setError(''); }} onBlur={() => setTouched(seen => ({ ...seen, years: true }))} />
    <Text style={[type.foot, { color: t.secondary, marginTop: 4 }]}>
      Saving this form does not verify or publish your business. Customers see your profile once Keystone has approved your documents.
    </Text>
  </Screen>;
}
