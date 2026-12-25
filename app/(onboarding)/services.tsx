import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerManagement, type ProviderCategory } from '@/services/provider-management';
import { MultiSelectField } from '@/components/common/MultiSelectField';
import { CUSTOM_SERVICE_NAME, customNameProblem, dropdownCategories, isOtherCategory, serviceLabel, serviceRequest } from '@/services/service-choice.mjs';

const PRICE=/^\d+(?:\.\d{1,2})?$/;

export default function ProviderServices() {
  const {colors}=useTheme();
  const {user}=useAuth();
  const [profile,setProfile]=useState<ProviderSelf>();
  const [categories,setCategories]=useState<ProviderCategory[]>([]);
  // Services: several at once, each with its own optional price.
  const [selected,setSelected]=useState<string[]>([]);
  const [prices,setPrices]=useState<Record<string,string>>({});
  const [customName,setCustomName]=useState('');
  const [nameError,setNameError]=useState('');
  const [description,setDescription]=useState('');
  const [savedNames,setSavedNames]=useState<string[]>([]);
  const [error,setError]=useState('');
  const [progress,setProgress]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const savingRef=useRef(false);
  const accountRef=useRef(user?.id);
  accountRef.current=user?.id;

  useEffect(()=>{
    const owner=user?.id,controller=new AbortController();
    if(!owner){setError('Sign in as a provider first.');setLoading(false);return ()=>controller.abort();}
    setError('');setLoading(true);setProfile(undefined);setSavedNames([]);
    Promise.all([providerProfile.mine(controller.signal),providerManagement.categories(controller.signal)])
      .then(([next,cats])=>{if(!controller.signal.aborted&&accountRef.current===owner){setProfile(next);setCategories(cats);}})
      .catch(cause=>{if(!controller.signal.aborted&&accountRef.current===owner)setError(friendlyError(cause));})
      .finally(()=>{if(!controller.signal.aborted&&accountRef.current===owner)setLoading(false);});
    return ()=>controller.abort();
  },[user?.id,attempt]);

  const options=useMemo(()=>dropdownCategories(categories),[categories]);
  const chosen=useMemo(()=>selected.map(id=>options.find(cat=>cat.id===id)).filter((cat):cat is ProviderCategory=>Boolean(cat)),[selected,options]);
  const other=chosen.some(cat=>isOtherCategory(cat));
  const chooseServices=(ids:string[])=>{setSelected(ids);setNameError('');setSavedNames([]);};

  const dirty=Boolean(selected.length||customName.trim()||Object.values(prices).some(v=>v.trim())||description.trim());
  const leave=()=>dirty?Alert.alert('Discard these entries?','Your edits are not saved until Keystone confirms the request.',[
    {text:'Stay',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>router.back()},
  ]):router.back();
  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(!dirty)return false;leave();return true;});
    return ()=>subscription.remove();
  },[dirty]);

  /** Saves each chosen service in turn. Saved ones leave the selection; any that fail stay chosen with the reason shown. */
  const saveServices=async()=>{
    if(!profile||!chosen.length||savingRef.current)return;
    const problem=other?customNameProblem(customName):null;
    setNameError(problem??'');
    if(problem)return;
    const badPrice=chosen.find(cat=>{const cost=(prices[cat.id]??'').trim();return cost&&(!PRICE.test(cost)||!Number.isFinite(Number(cost)));});
    if(badPrice){setError(`Enter a valid base price for ${badPrice.name} in INR, with up to two decimal places.`);return;}
    const owner=user?.id;
    savingRef.current=true;setBusy(true);setError('');setSavedNames([]);
    const done:string[]=[],failed:string[]=[];
    try{
      for(const [index,category] of chosen.entries()){
        if(accountRef.current!==owner)return;
        setProgress(`Saving service ${index+1} of ${chosen.length}…`);
        const body=serviceRequest({category,customName,basePrice:(prices[category.id]??'').trim(),description});
        if(!body)continue;
        try{
          const created=await providerManagement.saveService(profile.id,body);
          done.push(category.id);
          setSavedNames(previous=>[...previous,serviceLabel(created,category)]);
        }catch(cause){failed.push(`${category.name}: ${friendlyError(cause)}`);}
      }
      if(accountRef.current!==owner)return;
      setSelected(previous=>previous.filter(id=>!done.includes(id)));
      setPrices(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!done.includes(id))));
      if(done.length&&!failed.length){setCustomName('');setDescription('');}
      if(failed.length)setError(`${done.length} of ${chosen.length} saved. Not saved — ${failed.join('; ')}`);
      else Alert.alert(done.length===1?'Service saved':`${done.length} services saved`,'Keystone has stored your services. Public discovery still depends on verification and publication.');
    }finally{savingRef.current=false;setBusy(false);setProgress('');}
  };

  if(loading)return <Loading variant="form" label="Loading business services…"/>;
  return <SafeAreaView edges={['top']} style={[s.safe,{backgroundColor:colors.background}]}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <Button title="‹ Back to profile" tone="outline" onPress={leave} disabled={busy}/>
      <ScreenHeader title="Services" detail="Choose the services you offer. Your business address and the areas you serve are under Location and service areas."/><Button title="Location and service areas" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      {progress?<Text accessibilityLiveRegion="polite" style={{color:colors.secondary}}>{progress}</Text>:null}
      {!profile?<Card><Text style={{color:colors.warning}}>Unable to load your provider profile. Sign in again or retry later.</Text>
        {user?.id?<Button title="Try again" tone="outline" onPress={()=>setAttempt(n=>n+1)}/>:null}</Card>:<>
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Add or update services</Text>
          <Text style={{color:colors.secondary}}>Tick every service you offer — you can choose several. If yours is not listed, tick Other and type its name. One service per category: saving the same one again updates it.</Text>
          {options.length===0?<Text style={{color:colors.warning}}>No service categories are available yet. Try again later.</Text>:
            <MultiSelectField label="Services" placeholder="Choose your services" values={selected} onChange={chooseServices} disabled={busy}
              searchPlaceholder={options.length>8?'Search services':undefined}
              options={options.map(cat=>({value:cat.id,label:cat.name,...(isOtherCategory(cat)?{hint:'Not listed? Name your service yourself',always:true}:{})}))}/>}
          {chosen.length?<View style={{gap:spacing.sm}}>
            {chosen.map(cat=><View key={cat.id} style={[s.row,{borderColor:colors.border}]}>
              <View style={s.rowHead}>
                <Text style={{color:colors.text,fontWeight:'700',flex:1}}>{isOtherCategory(cat)&&customName.trim()?customName.trim():cat.name}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${cat.name}`} hitSlop={10} disabled={busy}
                  onPress={()=>chooseServices(selected.filter(id=>id!==cat.id))}><Text style={{color:colors.danger,fontWeight:'800'}}>Remove</Text></Pressable>
              </View>
              {isOtherCategory(cat)?<Field label="Your service" placeholder="For example, Balloon decor" value={customName} editable={!busy} maxLength={CUSTOM_SERVICE_NAME.max}
                autoCapitalize="words" error={nameError||undefined} onChangeText={text=>{setCustomName(text);if(nameError)setNameError('');}}/>:null}
              <Field label="Base price (INR, optional)" value={prices[cat.id]??''} keyboardType="decimal-pad" editable={!busy} maxLength={20}
                onChangeText={text=>setPrices(previous=>({...previous,[cat.id]:text}))}/>
            </View>)}
          </View>:null}
          {other?<Text style={{color:colors.secondary}}>You can list one service under Other. Saving Other again renames it.</Text>:null}
          {chosen.length?<Field label={chosen.length>1?'Description (optional, used for each service)':'Service description (optional)'} value={description} onChangeText={setDescription} multiline maxLength={2000} editable={!busy}/>:null}
          <Button title={busy&&progress.startsWith('Saving')?'Saving…':chosen.length>1?`Save ${chosen.length} services`:'Save service'} onPress={()=>void saveServices()}
            disabled={busy||!chosen.length||(other&&!customName.trim())}/>
          {savedNames.length?<View style={{gap:6}}><StatusBadge status="SAVED"/><Text style={{color:colors.secondary}}>{savedNames.join(', ')} saved. Customers see it once your business is verified.</Text></View>:null}
        </Card>
        <Text style={{color:colors.secondary,lineHeight:20}}>Services you saved before show here once your business is verified.</Text>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
const s=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.lg,gap:spacing.lg,paddingBottom:spacing.xxl},title:{fontWeight:'800',fontSize:17},
  row:{borderWidth:1,borderRadius:12,padding:spacing.md,gap:spacing.sm},rowHead:{flexDirection:'row',alignItems:'center',gap:10},
  chips:{flexDirection:'row',flexWrap:'wrap',gap:8},chip:{borderWidth:1,borderRadius:999,paddingHorizontal:12,paddingVertical:7},
});
