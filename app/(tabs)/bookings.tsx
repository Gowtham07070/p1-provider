import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Field, ScreenHeader } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { isUUID } from '@/services/provider-readiness.mjs';

export default function Bookings(){
  const {colors}=useTheme();
  const [lookup,setLookup]=useState(''),[error,setError]=useState('');
  const open=()=>{
    if(!isUUID(lookup.trim())){setError('Enter a valid Keystone booking reference (UUID).');return}
    setError('');router.push(`/bookings/${lookup.trim()}` as never);
  };
  return <SafeAreaView edges={['top']} style={[styles.safe,{backgroundColor:colors.background}]}>
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeader title="Booking management" detail="Track authorized bookings and ongoing event assignments."/>
      <Card>
        <Text style={[styles.heading,{color:colors.text}]}>Booking list temporarily unavailable</Text>
        <Text style={[styles.body,{color:colors.secondary}]}>The current Keystone API supports individual booking lookups by ID but does not yet provide a provider booking list. An accepted quotation does not automatically create a confirmed booking.</Text>
        <Button title="Review quotations" onPress={()=>router.push('/(tabs)/quotations' as never)}/>
        <Button title="Manage assigned events" tone="outline" onPress={()=>router.push('/(tabs)/assignments' as never)}/>
      </Card>
      <Card>
        <Text style={[styles.heading,{color:colors.text}]}>Look up an existing booking</Text>
        <Text style={[styles.body,{color:colors.secondary}]}>If Keystone staff provided a booking UUID, you can inspect that booking. The server checks that your account is authorized.</Text>
        <Field label="Booking UUID" value={lookup} onChangeText={value=>{setLookup(value);setError('')}} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" autoCapitalize="none" maxLength={36}/>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
        <Button title="Open booking details" onPress={open} disabled={!lookup.trim()}/>
      </Card>
      <Text style={[styles.body,{color:colors.secondary}]}>No booking, provider payment or event confirmation is created by opening this page.</Text>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.lg,paddingBottom:spacing.xxl,gap:spacing.lg},
  heading:{fontSize:17,fontWeight:'800'},body:{fontSize:14,lineHeight:21}
});
