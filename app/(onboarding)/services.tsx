import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { ApiError, friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerManagement, type ProviderCategory } from '@/services/provider-management';
import { MultiSelectField, type MultiSelectOption } from '@/components/common/MultiSelectField';
import { CUSTOM_SERVICE_NAME, customNameProblem, dropdownCategories, isOtherCategory, serviceLabel, serviceRequest } from '@/services/service-choice.mjs';
import {
  CUSTOM_AREA_NAME, OTHER_AREA, areaNameProblem, areaOptions, areaRequest, chosenArea, isAreaListed, pincodeDigits, pincodeProblem, servedAreaLabel,
  type AreaCatalog,
} from '@/services/area-choice.mjs';

type Area=NonNullable<ProviderSelf['areas']>[number];
/** The most areas added in one go; each is its own request. */
const MAX_AREAS_AT_ONCE=50;
const PRICE=/^\d+(?:\.\d{1,2})?$/;
/** The HTTP status of a failed request: the client turns errors into ApiError, which carries it as `status`. */
const statusOf=(cause:unknown)=>cause instanceof ApiError?cause.status:undefined;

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
  // Areas: several listed areas at once, or one typed in under Other area.
  const [catalog,setCatalog]=useState<AreaCatalog>();
  const [catalogError,setCatalogError]=useState('');
  const [catalogAttempt,setCatalogAttempt]=useState(0);
  const [areaChoices,setAreaChoices]=useState<string[]>([]);
  const [otherArea,setOtherArea]=useState(false);
  const [areaName,setAreaName]=useState('');
  const [pincode,setPincode]=useState('');
  const [areaNameError,setAreaNameError]=useState('');
  const [pincodeError,setPincodeError]=useState('');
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

  // The area list loads on its own, so a failure there still leaves the services part of the screen usable.
  useEffect(()=>{
    const controller=new AbortController();
    setCatalogError('');
    providerManagement.areaCatalog(controller.signal)
      .then(next=>{if(!controller.signal.aborted)setCatalog(next);})
      .catch(cause=>{if(!controller.signal.aborted)setCatalogError(friendlyError(cause));});
    return ()=>controller.abort();
  },[catalogAttempt]);

  const options=useMemo(()=>dropdownCategories(categories),[categories]);
  const chosen=useMemo(()=>selected.map(id=>options.find(cat=>cat.id===id)).filter((cat):cat is ProviderCategory=>Boolean(cat)),[selected,options]);
  const other=chosen.some(cat=>isOtherCategory(cat));
  const chooseServices=(ids:string[])=>{setSelected(ids);setNameError('');setSavedNames([]);};

  /** The listed areas (and the whole city) as ticks; ones the business already serves show ticked and cannot be added again. */
  const areaList=useMemo(()=>areaOptions(catalog).filter(option=>option.value!==OTHER_AREA).map(option=>{
    const listed=isAreaListed(profile?.areas,chosenArea({choice:option.value,catalog,name:'',pincode:''}));
    const entry:MultiSelectOption=listed?{...option,always:false,locked:true,hint:'Already in your areas'}:{...option,always:false};
    return entry;
  }),[catalog,profile?.areas]);
  const pendingAreas=areaChoices.filter(value=>areaList.some(option=>option.value===value&&!option.locked));
  const labelOf=(value:string)=>areaList.find(option=>option.value===value)?.label??value;

  const dirty=Boolean(selected.length||customName.trim()||Object.values(prices).some(v=>v.trim())||description.trim()||areaChoices.length||areaName.trim()||pincode);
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

  /** Adds each ticked area in turn, by its id. An area Keystone says is already listed counts as done. */
  const addChosenAreas=async()=>{
    if(!profile||!catalog||!pendingAreas.length||savingRef.current)return;
    const owner=user?.id;
    savingRef.current=true;setBusy(true);setError('');
    const added:Area[]=[],done:string[]=[],failed:string[]=[];
    let refresh=false;
    try{
      for(const [index,choice] of pendingAreas.entries()){
        if(accountRef.current!==owner)return;
        setProgress(`Adding area ${index+1} of ${pendingAreas.length}…`);
        const body=areaRequest({choice,catalog,name:'',pincode:''});
        if(!body)continue;
        try{added.push(await providerManagement.addArea(profile.id,body));done.push(choice);}
        catch(cause){
          if(statusOf(cause)===409){done.push(choice);refresh=true;}
          else failed.push(`${labelOf(choice)}: ${friendlyError(cause)}`);
        }
      }
      if(accountRef.current!==owner)return;
      setProfile(prev=>prev?{...prev,areas:[...(prev.areas||[]),...added]}:prev);
      setAreaChoices(previous=>previous.filter(value=>!done.includes(value)));
      if(refresh)void providerProfile.mine().then(next=>{if(accountRef.current===owner)setProfile(next);}).catch(()=>undefined);
      if(failed.length)setError(`${done.length} of ${pendingAreas.length} added. Not added — ${failed.join('; ')}`);
      else Alert.alert(done.length===1?'Service area added':`${done.length} service areas added`,'They are now on your list of areas. Your public listing remains subject to approval.');
    }finally{savingRef.current=false;setBusy(false);setProgress('');}
  };

  /** An area that is not listed: its name and pincode typed in. */
  const addOtherArea=async()=>{
    if(!profile||!catalog||savingRef.current)return;
    const nameProblem=areaNameProblem(areaName),codeProblem=pincodeProblem(pincode);
    setAreaNameError(nameProblem??'');setPincodeError(codeProblem??'');
    if(nameProblem||codeProblem)return;
    const input={choice:OTHER_AREA,catalog,name:areaName,pincode};
    const body=areaRequest(input);
    if(!body)return;
    if(isAreaListed(profile.areas,chosenArea(input))){setError('This area is already listed for your business.');return;}
    savingRef.current=true;setBusy(true);setError('');
    try {
      const added=await providerManagement.addArea(profile.id,body);
      if(accountRef.current!==user?.id)return;
      setProfile(prev=>prev?{...prev,areas:[...(prev.areas||[]),added]}:prev);
      setAreaName('');setPincode('');
      Alert.alert('Service area added',`${servedAreaLabel(added)} is now on your list of areas. Your public listing remains subject to approval.`);
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setBusy(false);}
  };

  const removeArea=(area:Area)=>Alert.alert('Remove this area?',`${servedAreaLabel(area)} will no longer be listed as an area you serve.`,[
    {text:'Keep',style:'cancel'},
    {text:'Remove',style:'destructive',onPress:()=>void (async()=>{
      if(!profile||savingRef.current)return;
      savingRef.current=true;setBusy(true);setError('');
      try{
        await providerManagement.removeArea(profile.id,area.id);
        if(accountRef.current!==user?.id)return;
        setProfile(prev=>prev?{...prev,areas:(prev.areas||[]).filter(item=>item.id!==area.id)}:prev);
      }catch(cause){setError(friendlyError(cause));}
      finally{savingRef.current=false;setBusy(false);}
    })()},
  ]);

  if(loading)return <Loading variant="form" label="Loading business services…"/>;
  return <SafeAreaView edges={['top']} style={[s.safe,{backgroundColor:colors.background}]}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <Button title="‹ Back to profile" tone="outline" onPress={leave} disabled={busy}/>
      <ScreenHeader title="Services & coverage" detail="Choose the services you offer and the areas you serve."/><Button title="Set my business GPS location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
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
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Service areas</Text>
          <Text style={{color:colors.secondary}}>Areas you serve now:</Text>
          {(profile.areas||[]).length?profile.areas!.map(area=><View key={area.id} style={s.rowHead}>
            <Text style={{color:colors.text,flex:1}}>• {servedAreaLabel(area)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${servedAreaLabel(area)}`} hitSlop={10} disabled={busy} onPress={()=>removeArea(area)}>
              <Text style={{color:colors.danger,fontWeight:'800'}}>Remove</Text>
            </Pressable>
          </View>):<Text style={{color:colors.secondary}}>You haven’t added any areas yet.</Text>}
          {catalogError?<View style={{gap:spacing.sm}}>
            <Text style={{color:colors.warning}}>Couldn’t load the list of areas. {catalogError}</Text>
            <Button title="Try again" tone="outline" onPress={()=>setCatalogAttempt(n=>n+1)}/>
          </View>:!catalog?<Text style={{color:colors.secondary}}>Loading areas…</Text>:<>
            <Text style={{color:colors.secondary}}>Tick every area you serve; each one shows its pincode. Search by name or pincode.</Text>
            <MultiSelectField label="Areas" placeholder="Choose areas" values={areaChoices} onChange={setAreaChoices} disabled={busy}
              options={areaList} searchPlaceholder="Search by area or pincode" max={MAX_AREAS_AT_ONCE}
              noMatchMessage="No listed area matches. Use “Area not listed?” below to type it in."/>
            {pendingAreas.length?<View style={s.chips}>
              {pendingAreas.map(value=><Pressable key={value} accessibilityRole="button" accessibilityLabel={`Untick ${labelOf(value)}`} disabled={busy}
                onPress={()=>setAreaChoices(previous=>previous.filter(item=>item!==value))}
                style={[s.chip,{borderColor:colors.border,backgroundColor:colors.input}]}>
                <Text style={{color:colors.text}}>{labelOf(value)}  ✕</Text>
              </Pressable>)}
            </View>:null}
            <Button title={busy&&progress.startsWith('Adding')?'Adding…':pendingAreas.length>1?`Add ${pendingAreas.length} areas`:'Add service area'}
              onPress={()=>void addChosenAreas()} disabled={busy||!pendingAreas.length}/>
            <Pressable accessibilityRole="button" accessibilityState={{expanded:otherArea}} hitSlop={8}
              onPress={()=>{setOtherArea(v=>!v);setAreaNameError('');setPincodeError('');}}>
              <Text style={{color:colors.primary,fontWeight:'700'}}>{otherArea?'Hide':'Area not listed? Type its name and pincode'}</Text>
            </Pressable>
            {otherArea?<>
              <Field label="Area name" placeholder="For example, Kodichikkanahalli" value={areaName} editable={!busy} maxLength={CUSTOM_AREA_NAME.max}
                autoCapitalize="words" error={areaNameError||undefined} onChangeText={text=>{setAreaName(text);if(areaNameError)setAreaNameError('');}}/>
              <Field label="Pincode" placeholder="6 digits, like 560076" value={pincode} editable={!busy} maxLength={6} keyboardType="number-pad"
                error={pincodeError||undefined} onChangeText={text=>{setPincode(pincodeDigits(text));if(pincodeError)setPincodeError('');}}/>
              <Button title="Add this area" tone="outline" onPress={()=>void addOtherArea()} disabled={busy||!areaName.trim()||pincode.length!==6}/>
            </>:null}
          </>}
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
