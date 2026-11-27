import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { radius, spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { geocodedBusinessArea, validLocationInput } from '@/services/provider-readiness.mjs';

type Draft={city:string;address:string;latitude:string;longitude:string};
const blank:Draft={city:'',address:'',latitude:'',longitude:''};
const fromProfile=(profile:ProviderSelf):Draft=>({
  city:profile.city||profile.areas?.[0]?.city||'',address:profile.address||'',
  latitude:typeof profile.latitude==='number'?String(profile.latitude):'',
  longitude:typeof profile.longitude==='number'?String(profile.longitude):'',
});
export default function BusinessLocation(){
  const {colors}=useTheme();
  const {user}=useAuth();
  const [profile,setProfile]=useState<ProviderSelf>();
  const [draft,setDraft]=useState<Draft>(blank);
  const [persisted,setPersisted]=useState<Draft>(blank);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [locating,setLocating]=useState(false);
  const [loading,setLoading]=useState(true);
  const [reload,setReload]=useState(0);
  const pending=useRef(false);
  const ownerRef=useRef(user?.id);
  ownerRef.current=user?.id;
  useFocusEffect(useCallback(()=>{
    const abort=new AbortController();
    const owner=user?.id;
    setError('');setLoading(true);setNotice('');
    if(!owner){setLoading(false);setError('Sign in as a provider to edit your business location.');return()=>abort.abort()}
    void providerProfile.mine(abort.signal).then(result=>{
      if(abort.signal.aborted||ownerRef.current!==owner)return;
      setProfile(result);
      const incoming=fromProfile(result);setDraft(incoming);setPersisted(incoming);
    }).catch(cause=>{if(!abort.signal.aborted&&ownerRef.current===owner)setError(friendlyError(cause))})
      .finally(()=>{if(!abort.signal.aborted)setLoading(false)});
    return()=>abort.abort();
  },[user?.id,reload]));
  const change=(field:keyof Draft)=>(value:string)=>{setDraft(current=>({...current,[field]:value}));setError('');setNotice('')};
  const changed=JSON.stringify(draft)!==JSON.stringify(persisted);
  const leave=()=>{if(!changed){router.back();return}
    Alert.alert('Discard unsaved location changes?','Your location is saved only after you confirm.',[
      {text:'Continue editing',style:'cancel'},
      {text:'Discard',style:'destructive',onPress:()=>router.back()},
    ]);
  };
  const gps=async()=>{
    if(busy||locating)return;
    setLocating(true);setError('');setNotice('');
    try{
      const permission=await Location.requestForegroundPermissionsAsync();
      if(permission.status!=='granted'){
        setNotice('Location permission was declined. Enter your business coordinates manually.');
        return;
      }
      const position=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
      const latitude=Number(position.coords.latitude.toFixed(6));
      const longitude=Number(position.coords.longitude.toFixed(6));
      let area={city:'',address:''};
      try{
        const entries=await Location.reverseGeocodeAsync({latitude,longitude});
        area=geocodedBusinessArea(entries[0]);
      }catch{
        // Geocoding is optional; coordinates remain editable if it is unavailable.
      }
      setDraft(current=>({
        ...current,latitude:String(latitude),longitude:String(longitude),
        city:current.city.trim()||area.city,
        address:current.address.trim()||area.address,
      }));
      setNotice('Coordinates are loaded but NOT uploaded. Check the city and address, then tap Save location.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to read device location. Enter coordinates manually.')}
    finally{setLocating(false)}
  };
  const save=async()=>{
    if(pending.current||!profile||loading||locating)return;
    let payload;
    try{payload=validLocationInput(draft)}catch(cause){setError(cause instanceof Error?cause.message:'Enter a valid business location.');return}
    pending.current=true;setBusy(true);setError('');setNotice('');
    const owner=user?.id,profileId=profile.id;
    try{
      const updated=await providerProfile.saveLocation(profileId,payload);
      if(ownerRef.current!==owner||updated.id!==profileId)throw new Error('Provider session changed. Reload and verify your business location.');
      const saved={...draft,latitude:String(updated.latitude),longitude:String(updated.longitude),
        city:updated.city||payload.city,address:updated.address||''};
      setPersisted(saved);setDraft(saved);setProfile(old=>old?{...old,...updated}:old);
      setNotice('Keystone confirmed your business location. Public visibility still requires verification and service coverage.');
    }catch(cause){setError(friendlyError(cause))}
    finally{pending.current=false;setBusy(false)}
  };
  if(loading)return <Loading label="Loading saved business location…"/>;
  return <SafeAreaView edges={['top']} style={[styles.safe,{backgroundColor:colors.background}]}>
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Button title="‹ Back" tone="outline" onPress={leave} disabled={busy||locating}/>
        <ScreenHeader title="Business location" detail="Set your business base. Your device location is requested only when you press Use my current location."/>
        <Card>
          <Text style={[styles.heading,{color:colors.text}]}>Your registered business base</Text>
          <Text style={[styles.description,{color:colors.secondary}]}>Use the physical location of your business, not a customer's event venue. Edit the coordinates if the phone is somewhere else.</Text>
          {persisted.latitude&&persisted.longitude?<StatusBadge status="LOCATION SAVED"/>:<StatusBadge status="LOCATION NOT SAVED"/>}
          <Text style={[styles.description,{color:colors.secondary}]}>GPS coordinates are not background-tracked or sent automatically. Saving them is an explicit action.</Text>
        </Card>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
        {notice?<Card><Text style={{color:colors.success}}>{notice}</Text></Card>:null}
        <Button title={locating?'Reading location…':'Use my current location'} tone="outline" disabled={busy||locating} onPress={()=>void gps()}/>
        <Field label="Business city *" placeholder="Bengaluru" value={draft.city} onChangeText={change('city')} maxLength={120} editable={!busy}/>
        <Field label="Business address (optional)" placeholder="Area, road and building" value={draft.address} onChangeText={change('address')} maxLength={500} multiline editable={!busy} style={styles.address}/>
        <View style={styles.coordinates}>
          <View style={styles.coord}><Field label="Latitude *" placeholder="12.971599" value={draft.latitude} onChangeText={change('latitude')} keyboardType="numbers-and-punctuation" editable={!busy}/></View>
          <View style={styles.coord}><Field label="Longitude *" placeholder="77.594566" value={draft.longitude} onChangeText={change('longitude')} keyboardType="numbers-and-punctuation" editable={!busy}/></View>
        </View>
        <Button title={busy?'Saving…':'Save location to Keystone'} disabled={!profile||busy||locating||!changed} onPress={()=>void save()}/>
        <Card>
          <Text style={[styles.heading,{color:colors.text}]}>Where customers can find you</Text>
          <Text style={[styles.description,{color:colors.secondary}]}>Your customer-visible coverage is controlled separately under Services & coverage. A saved GPS pin does not automatically make your business approved or nearby to every customer.</Text>
          <Button title="Manage my service areas" tone="outline" onPress={()=>router.push('/(onboarding)/services' as never)}/>
          <Text style={[styles.description,{color:colors.secondary}]}>A distance radius, live availability, and map dispatch are not supported by the current Keystone discovery API.</Text>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.lg,paddingBottom:spacing.xxl,gap:spacing.lg},
  heading:{fontSize:17,fontWeight:'800'},description:{fontSize:14,lineHeight:21},
  coordinates:{flexDirection:'row',gap:spacing.sm},coord:{flex:1,minWidth:0},
  address:{minHeight:78,textAlignVertical:'top',paddingTop:12},
});
