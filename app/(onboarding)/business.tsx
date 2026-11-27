import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile } from '@/services/provider-profile';

export default function Business() {
  const {colors}=useTheme();
  const {user}=useAuth();
  const [providerId,setProviderId]=useState('');
  const [businessName,setBusinessName]=useState('');
  const [description,setDescription]=useState('');
  const [price,setPrice]=useState('');
  const [descriptionTouched,setDescriptionTouched]=useState(false);
  const [priceTouched,setPriceTouched]=useState(false);
  const [loadedName,setLoadedName]=useState('');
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
      }
    }).catch(cause=>{
      if(!controller.signal.aborted&&ownerRef.current===owner)setError(friendlyError(cause));
    }).finally(()=>{if(!controller.signal.aborted&&ownerRef.current===owner)setLoading(false);});
    return ()=>controller.abort();
  },[user?.id]);

  const changed=businessName.trim()!==loadedName||descriptionTouched||priceTouched;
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
    const amount=price.trim();
    if(amount && (!/^(?:\d+)(?:\.\d{1,2})?$/.test(amount)||!Number.isFinite(Number(amount)))){
      setError('Enter a valid starting price (INR) with up to two decimal places.');return;
    }
    savingRef.current=true;setSaving(true);setError('');
    try {
      const result=await providerProfile.save(providerId,{
        businessName:name,
        ...(descriptionTouched?{description:description.trim()}:{}),
        ...(priceTouched&&amount?{startingPrice:amount}:{}),
      });
      if(result.id!==providerId||ownerRef.current!==user?.id)throw new Error('Provider account changed while saving. Reload and verify your profile.');
      setLoadedName(result.businessName);
      setDescriptionTouched(false);setPriceTouched(false);
      Alert.alert('Business details saved','Keystone confirmed your profile update. Verification and publication still require review.',[
        {text:'Continue to dashboard',onPress:()=>router.replace('/(tabs)/dashboard')},
        {text:'Stay here'},
      ]);
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setSaving(false);}
  };
  if(loading)return <Loading label="Loading your business profile…"/>;
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={s.safe}>
      <ScrollView contentContainerStyle={s.form} keyboardShouldPersistTaps="handled">
        <ScreenHeader eyebrow="KEYSTONE PROVIDER" title="Business information" detail="Edit your registered business profile securely."/>
        <Card>
          <Text style={{color:colors.secondary,lineHeight:21}}>
            Your business name is loaded from Keystone. Description and pricing are optional changes; leaving them blank will not overwrite previously saved information.
          </Text>
          <Text style={{color:colors.warning,lineHeight:21}}>
            Saving this form does not verify or publish your business.
          </Text>
        </Card>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
        <Field label="Business name" value={businessName} onChangeText={value=>{setBusinessName(value);setError('')}} editable={!saving} maxLength={120}/>
        <Field label="Update description (optional)" value={description} onChangeText={value=>{setDescription(value);setDescriptionTouched(true);}} multiline style={s.large} editable={!saving} maxLength={2000}/>
        <Field label="Update starting price (INR, optional)" value={price} onChangeText={value=>{setPrice(value);setPriceTouched(true);}} keyboardType="decimal-pad" editable={!saving} maxLength={25}/>
        <Button title={saving?'Saving…':'Save business details'} onPress={()=>void save()} disabled={!providerId||saving}/>
        <Button title="Back" tone="outline" onPress={leave} disabled={saving}/>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1},form:{padding:spacing.xxl,gap:spacing.lg,flexGrow:1},large:{minHeight:110,textAlignVertical:'top',paddingTop:12}});
