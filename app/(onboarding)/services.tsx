import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerManagement, type ProviderCategory, type ProviderService } from '@/services/provider-management';

export default function ProviderServices() {
  const {colors}=useTheme();
  const {user}=useAuth();
  const [profile,setProfile]=useState<ProviderSelf>();
  const [categories,setCategories]=useState<ProviderCategory[]>([]);
  const [selected,setSelected]=useState('');
  const [basePrice,setBasePrice]=useState('');
  const [description,setDescription]=useState('');
  const [city,setCity]=useState('');
  const [locality,setLocality]=useState('');
  const [saved,setSaved]=useState<ProviderService>();
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const savingRef=useRef(false);
  const accountRef=useRef(user?.id);
  accountRef.current=user?.id;

  useEffect(()=>{
    const owner=user?.id,controller=new AbortController();
    if(!owner){setError('Sign in as a provider first.');setLoading(false);return ()=>controller.abort();}
    setError('');setLoading(true);setProfile(undefined);setSaved(undefined);
    Promise.all([providerProfile.mine(controller.signal),providerManagement.categories(controller.signal)])
      .then(([next,cats])=>{if(!controller.signal.aborted&&accountRef.current===owner){setProfile(next);setCategories(cats);}})
      .catch(cause=>{if(!controller.signal.aborted&&accountRef.current===owner)setError(friendlyError(cause));})
      .finally(()=>{if(!controller.signal.aborted&&accountRef.current===owner)setLoading(false);});
    return ()=>controller.abort();
  },[user?.id]);

  const dirty=Boolean(selected||basePrice.trim()||description.trim()||city.trim()||locality.trim());
  const leave=()=>dirty?Alert.alert('Discard these entries?','Your edits are not saved until Keystone confirms the request.',[
    {text:'Stay',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>router.back()},
  ]):router.back();
  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(!dirty)return false;leave();return true;});
    return ()=>subscription.remove();
  },[dirty]);

  const saveService=async()=>{
    if(!profile||!selected||savingRef.current)return;
    const cost=basePrice.trim();
    if(cost&&(!/^\d+(?:\.\d{1,2})?$/.test(cost)||!Number.isFinite(Number(cost)))){
      setError('Enter a valid base price in INR with up to two decimal places.');return;
    }
    savingRef.current=true;setBusy(true);setError('');
    try {
      const created=await providerManagement.saveService(profile.id,{
        categoryId:selected,...(cost?{basePrice:cost}:{}),...(description.trim()?{description:description.trim()}:{}),
      });
      if(accountRef.current!==user?.id)return;
      setSaved(created);setBasePrice('');setDescription('');
      Alert.alert('Service saved','Keystone has stored this service. Public discovery still depends on verification and publication.');
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setBusy(false);}
  };
  const addArea=async()=>{
    if(!profile||savingRef.current)return;
    const place=city.trim(),neighborhood=locality.trim();
    if(place.length<2||place.length>120){setError('Enter a valid city of 2–120 characters.');return;}
    if(neighborhood.length>160){setError('Locality must be 160 characters or less.');return;}
    const exists=profile.areas?.some(area=>
      area.city.trim().toLowerCase()===place.toLowerCase() &&
      (area.locality||'').trim().toLowerCase()===neighborhood.toLowerCase()
    );
    if(exists){setError('This coverage area is already listed for your business.');return;}
    savingRef.current=true;setBusy(true);setError('');
    try {
      const added=await providerManagement.addArea(profile.id,{city:place,...(neighborhood?{locality:neighborhood}:{})});
      if(accountRef.current!==user?.id)return;
      setProfile(prev=>prev?{...prev,areas:[...(prev.areas||[]),added]}:prev);
      setCity('');setLocality('');
      Alert.alert('Coverage area added','Keystone has stored this area. Your public listing remains subject to approval.');
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setBusy(false);}
  };
  if(loading)return <Loading label="Loading business services…"/>;
  return <SafeAreaView edges={['top']} style={[s.safe,{backgroundColor:colors.background}]}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <Button title="‹ Back to profile" tone="outline" onPress={leave} disabled={busy}/>
      <ScreenHeader title="Services & coverage" detail="Choose the services you offer and the cities you serve."/><Button title="Set my business GPS location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      {!profile?<Card><Text style={{color:colors.warning}}>Unable to load your provider profile. Sign in again or retry later.</Text></Card>:<>
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Add or update a service</Text>
          <Text style={{color:colors.secondary}}>One service per category. Saving again updates its details, rather than creating a second category entry.</Text>
          {categories.length===0?<Text style={{color:colors.warning}}>No service categories are available.</Text>:
            <View style={{gap:8}}>
              {categories.map(cat=><Pressable key={cat.id} accessibilityRole="radio" accessibilityState={{selected:selected===cat.id}}
                onPress={()=>setSelected(cat.id)} style={[s.category,{backgroundColor:selected===cat.id?colors.input:colors.surface,borderColor:selected===cat.id?colors.primary:colors.border}]}>
                <Text style={{color:colors.text,fontWeight:selected===cat.id?'800':'500'}}>{selected===cat.id?'◉':'○'} {cat.name}</Text>
              </Pressable>)}
            </View>}
          <Field label="Base price (INR, optional)" value={basePrice} keyboardType="decimal-pad" editable={!busy} onChangeText={setBasePrice} maxLength={20}/>
          <Field label="Service description (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} editable={!busy}/>
          <Button title="Save service" onPress={()=>void saveService()} disabled={busy||!selected}/>
          {saved?<View style={{gap:6}}><StatusBadge status="SAVED"/><Text style={{color:colors.secondary}}>Latest update confirmed by Keystone. This is not proof of public visibility.</Text></View>:null}
        </Card>
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Service areas</Text>
          <Text style={{color:colors.secondary}}>Current areas returned for your signed-in provider profile:</Text>
          {(profile.areas||[]).length?profile.areas!.map(area=>
            <Text key={area.id} style={{color:colors.text}}>• {area.city}{area.locality?', '+area.locality:''}</Text>
          ):<Text style={{color:colors.secondary}}>No coverage areas recorded yet.</Text>}
          <Field label="City" value={city} onChangeText={setCity} editable={!busy} maxLength={120}/>
          <Field label="Locality (optional)" value={locality} onChangeText={setLocality} editable={!busy} maxLength={160}/>
          <Button title="Add coverage area" tone="outline" onPress={()=>void addArea()} disabled={busy||!city.trim()}/>
        </Card>
        <Text style={{color:colors.secondary,lineHeight:20}}>Existing services for unverified businesses cannot be listed through the current public endpoint. Verification and portfolio documents are managed separately.</Text>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1},content:{padding:spacing.lg,gap:spacing.lg,paddingBottom:spacing.xxl},title:{fontWeight:'800',fontSize:17},category:{padding:12,borderRadius:12,borderWidth:1,minHeight:46,justifyContent:'center'}});
