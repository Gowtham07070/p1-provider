import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { providerProfile, type ProviderSelf } from '@/services/provider-profile';
import { providerManagement, type ProviderCategory, type ProviderService } from '@/services/provider-management';
import { SelectField } from '@/components/common/SelectField';
import { CUSTOM_SERVICE_NAME, customNameProblem, dropdownCategories, isOtherCategory, serviceLabel, serviceRequest } from '@/services/service-choice.mjs';
import {
  CUSTOM_AREA_NAME, OTHER_AREA, areaNameProblem, areaOptions, areaRequest, chosenArea, isAreaListed, pincodeDigits, pincodeProblem, servedAreaLabel,
  type AreaCatalog,
} from '@/services/area-choice.mjs';

export default function ProviderServices() {
  const {colors}=useTheme();
  const {user}=useAuth();
  const [profile,setProfile]=useState<ProviderSelf>();
  const [categories,setCategories]=useState<ProviderCategory[]>([]);
  const [selected,setSelected]=useState('');
  const [customName,setCustomName]=useState('');
  const [nameError,setNameError]=useState('');
  const [basePrice,setBasePrice]=useState('');
  const [description,setDescription]=useState('');
  const [catalog,setCatalog]=useState<AreaCatalog>();
  const [catalogError,setCatalogError]=useState('');
  const [catalogAttempt,setCatalogAttempt]=useState(0);
  const [areaChoice,setAreaChoice]=useState('');
  const [areaName,setAreaName]=useState('');
  const [pincode,setPincode]=useState('');
  const [areaNameError,setAreaNameError]=useState('');
  const [pincodeError,setPincodeError]=useState('');
  const [saved,setSaved]=useState<ProviderService>();
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState(0);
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
  const chosen=options.find(cat=>cat.id===selected);
  const other=isOtherCategory(chosen);
  const choose=(id:string)=>{setSelected(id);setNameError('');setSaved(undefined);};
  const areaChoices=useMemo(()=>areaOptions(catalog),[catalog]);
  const otherArea=areaChoice===OTHER_AREA;
  const chooseArea=(value:string)=>{setAreaChoice(value);setAreaNameError('');setPincodeError('');setError('');};

  const dirty=Boolean(selected||customName.trim()||basePrice.trim()||description.trim()||areaChoice||areaName.trim()||pincode);
  const leave=()=>dirty?Alert.alert('Discard these entries?','Your edits are not saved until Keystone confirms the request.',[
    {text:'Stay',style:'cancel'},{text:'Discard',style:'destructive',onPress:()=>router.back()},
  ]):router.back();
  useEffect(()=>{
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(!dirty)return false;leave();return true;});
    return ()=>subscription.remove();
  },[dirty]);

  const saveService=async()=>{
    if(!profile||!chosen||savingRef.current)return;
    const cost=basePrice.trim();
    const problem=other?customNameProblem(customName):null;
    setNameError(problem??'');
    if(problem)return;
    if(cost&&(!/^\d+(?:\.\d{1,2})?$/.test(cost)||!Number.isFinite(Number(cost)))){
      setError('Enter a valid base price in INR with up to two decimal places.');return;
    }
    const body=serviceRequest({category:chosen,customName,basePrice:cost,description});
    if(!body)return;
    savingRef.current=true;setBusy(true);setError('');
    try {
      const created=await providerManagement.saveService(profile.id,body);
      if(accountRef.current!==user?.id)return;
      setSaved(created);setSelected('');setCustomName('');setBasePrice('');setDescription('');
      Alert.alert('Service saved','Keystone has stored this service. Public discovery still depends on verification and publication.');
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setBusy(false);}
  };
  const addArea=async()=>{
    if(!profile||!catalog||!areaChoice||savingRef.current)return;
    if(otherArea){
      const nameProblem=areaNameProblem(areaName),codeProblem=pincodeProblem(pincode);
      setAreaNameError(nameProblem??'');setPincodeError(codeProblem??'');
      if(nameProblem||codeProblem)return;
    }
    const input={choice:areaChoice,catalog,name:areaName,pincode};
    const body=areaRequest(input);
    if(!body)return;
    if(isAreaListed(profile.areas,chosenArea(input))){setError('This area is already listed for your business.');return;}
    savingRef.current=true;setBusy(true);setError('');
    try {
      const added=await providerManagement.addArea(profile.id,body);
      if(accountRef.current!==user?.id)return;
      setProfile(prev=>prev?{...prev,areas:[...(prev.areas||[]),added]}:prev);
      setAreaChoice('');setAreaName('');setPincode('');
      Alert.alert('Service area added',`${servedAreaLabel(added)} is now on your list of areas. Your public listing remains subject to approval.`);
    }catch(cause){setError(friendlyError(cause));}
    finally{savingRef.current=false;setBusy(false);}
  };
  const savedCategory=saved?categories.find(cat=>cat.id===saved.categoryId):undefined;
  if(loading)return <Loading label="Loading business services…"/>;
  return <SafeAreaView edges={['top']} style={[s.safe,{backgroundColor:colors.background}]}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <Button title="‹ Back to profile" tone="outline" onPress={leave} disabled={busy}/>
      <ScreenHeader title="Services & coverage" detail="Choose the services you offer and the areas you serve."/><Button title="Set my business GPS location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      {!profile?<Card><Text style={{color:colors.warning}}>Unable to load your provider profile. Sign in again or retry later.</Text>
        {user?.id?<Button title="Try again" tone="outline" onPress={()=>setAttempt(n=>n+1)}/>:null}</Card>:<>
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Add or update a service</Text>
          <Text style={{color:colors.secondary}}>Pick your service from the list. If it is not listed, pick Other and type its name. One service per category: saving the same one again updates it.</Text>
          {options.length===0?<Text style={{color:colors.warning}}>No service categories are available yet. Try again later.</Text>:
            <SelectField label="Service" placeholder="Choose your service" value={selected} onChange={choose} disabled={busy}
              options={options.map(cat=>({value:cat.id,label:cat.name,...(isOtherCategory(cat)?{hint:'Not listed? Name your service yourself'}:{})}))}/>}
          {other?<>
            <Field label="Your service" placeholder="For example, Balloon decor" value={customName} editable={!busy} maxLength={CUSTOM_SERVICE_NAME.max}
              autoCapitalize="words" error={nameError||undefined} onChangeText={text=>{setCustomName(text);if(nameError)setNameError('');}}/>
            <Text style={{color:colors.secondary}}>You can list one service under Other. Saving Other again renames it.</Text>
          </>:null}
          <Field label="Base price (INR, optional)" value={basePrice} keyboardType="decimal-pad" editable={!busy} onChangeText={setBasePrice} maxLength={20}/>
          <Field label="Service description (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} editable={!busy}/>
          <Button title={busy?'Saving…':'Save service'} onPress={()=>void saveService()} disabled={busy||!chosen||(other&&!customName.trim())}/>
          {saved?<View style={{gap:6}}><StatusBadge status="SAVED"/><Text style={{color:colors.secondary}}>{serviceLabel(saved,savedCategory)} saved. Customers see it once your business is verified.</Text></View>:null}
        </Card>
        <Card>
          <Text style={[s.title,{color:colors.text}]}>Service areas</Text>
          <Text style={{color:colors.secondary}}>Areas you serve now:</Text>
          {(profile.areas||[]).length?profile.areas!.map(area=>
            <Text key={area.id} style={{color:colors.text}}>• {servedAreaLabel(area)}</Text>
          ):<Text style={{color:colors.secondary}}>You haven’t added any areas yet.</Text>}
          {catalogError?<View style={{gap:spacing.sm}}>
            <Text style={{color:colors.warning}}>Couldn’t load the list of areas. {catalogError}</Text>
            <Button title="Try again" tone="outline" onPress={()=>setCatalogAttempt(n=>n+1)}/>
          </View>:!catalog?<Text style={{color:colors.secondary}}>Loading areas…</Text>:<>
            <Text style={{color:colors.secondary}}>Pick an area from the list; each one shows its pincode. If yours is not listed, pick Other area and type its name and pincode.</Text>
            <SelectField label="Area" placeholder="Choose an area" value={areaChoice} onChange={chooseArea} disabled={busy}
              options={areaChoices} searchable searchPlaceholder="Search by area or pincode"
              noMatchMessage="No listed area matches. Pick Other area to type it in."/>
            {otherArea?<>
              <Field label="Area name" placeholder="For example, Kodichikkanahalli" value={areaName} editable={!busy} maxLength={CUSTOM_AREA_NAME.max}
                autoCapitalize="words" error={areaNameError||undefined} onChangeText={text=>{setAreaName(text);if(areaNameError)setAreaNameError('');}}/>
              <Field label="Pincode" placeholder="6 digits, like 560076" value={pincode} editable={!busy} maxLength={6} keyboardType="number-pad"
                error={pincodeError||undefined} onChangeText={text=>{setPincode(pincodeDigits(text));if(pincodeError)setPincodeError('');}}/>
            </>:null}
            <Button title={busy?'Saving…':'Add service area'} tone="outline" onPress={()=>void addArea()}
              disabled={busy||!areaChoice||(otherArea&&(!areaName.trim()||pincode.length!==6))}/>
          </>}
        </Card>
        <Text style={{color:colors.secondary,lineHeight:20}}>Services you saved before show here once your business is verified.</Text>
      </>}
    </ScrollView>
  </SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1},content:{padding:spacing.lg,gap:spacing.lg,paddingBottom:spacing.xxl},title:{fontWeight:'800',fontSize:17}});
