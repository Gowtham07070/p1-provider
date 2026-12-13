import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler } from 'react-native';
import { Loading } from '@/components/common/UI';
import { Banner, Button, Field, Screen } from '@/ui';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';

export default function Business() {
  const {user}=useAuth();
  const [providerId,setProviderId]=useState('');
  const [businessName,setBusinessName]=useState('');
  const [description,setDescription]=useState('');
  const [descriptionTouched,setDescriptionTouched]=useState(false);
  const [loadedName,setLoadedName]=useState('');
  // undefined: this backend doesn't send the saved description, so an empty box keeps what was saved.
  const [savedDescription,setSavedDescription]=useState<string|null|undefined>(undefined);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const savingRef=useRef(false);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;

  useEffect(()=>{
    const controller=new AbortController();
    const owner=user?.id;
    if(!owner){setLoading(false);setError('Sign in as a provider before updating business details.');return ()=>controller.abort();}
    setLoading(true);setError('');
    providerProfile.mine(controller.signal).then(profile=>{
      if(!controller.signal.aborted&&ownerRef.current===owner){
        setProviderId(profile.id);
        setLoadedName(profile.businessName);
        setBusinessName(profile.businessName);
        if(profile.description!==undefined){setSavedDescription(profile.description);setDescription(profile.description??'');setDescriptionTouched(false);}
      }
    }).catch(cause=>{
      if(!controller.signal.aborted&&ownerRef.current===owner)setError(friendlyError(cause));
    }).finally(()=>{if(!controller.signal.aborted&&ownerRef.current===owner)setLoading(false);});
    return ()=>controller.abort();
  },[user?.id]);

  const changed=businessName.trim()!==loadedName||descriptionTouched;
  const leave=()=>{
    if(!changed){router.back();return;}
    Alert.alert('Discard unsaved changes?','Business details are saved only after Keystone confirms the update.',[
      {text:'Keep editing',style:'cancel'},
      {text:'Discard',style:'destructive',onPress:()=>router.back()},
    ]);
  };
  useEffect(()=>{
    const listener=BackHandler.addEventListener('hardwareBackPress',()=>{if(!changed)return false;leave();return true;});
    return ()=>listener.remove();
  },[changed]);

  const save=async()=>{
    if(savingRef.current||!providerId)return;
    const name=businessName.trim();
    if(name.length<2||name.length>120){setError('Enter a business name between 2 and 120 characters.');return;}
    savingRef.current=true;setSaving(true);setError('');
    try {
      const result=await providerProfile.save(providerId,{
        businessName:name,
        ...(descriptionTouched?{description:description.trim()}:{}),
      });
      if(result.id!==providerId||ownerRef.current!==user?.id)throw new Error('Provider account changed while saving. Reload and verify your profile.');
      setLoadedName(result.businessName);
      if(descriptionTouched)setSavedDescription(description.trim());
      setDescriptionTouched(false);
      Alert.alert('Business details saved','Keystone confirmed your profile update. Saving this form does not verify or publish your business; our team still reviews it.',[
        {text:'Continue to dashboard',onPress:()=>router.replace('/(tabs)/dashboard')},
        {text:'Stay here'},
      ]);
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setSaving(false);}
  };
  if(loading)return <Loading label="Loading your business profile…"/>;
  // v2 "Business details". The design drops the starting price; a saved price stays as it is.
  return <Screen
    header={{ kind: 'back', backLabel: 'Setup', onBack: leave, title: 'Business details' }}
    footer={<Button label="Save" busy={saving} disabled={!providerId} onPress={() => void save()} />}
  >
    {error ? <Banner tone="bad" icon="alert">{error}</Banner> : null}
    <Field label="Business name" value={businessName} onChangeText={value=>{setBusinessName(value);setError('')}} editable={!saving} maxLength={120} autoCapitalize="words"/>
    <Field label="What you do" value={description} onChangeText={value=>{setDescription(value);setDescriptionTouched(true);}} multiline editable={!saving} maxLength={400}
      hint={`Shown on your public profile. ${description.length} of 400 characters.${descriptionTouched||savedDescription!==undefined ? '' : ' Leave it empty to keep what you saved before.'}`}/>
  </Screen>;
}
