import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, ScreenHeader } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';

export default function Onboarding(){
  const {colors}=useTheme();
  return <SafeAreaView style={[styles.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeader eyebrow="PARTNER ONBOARDING" title="Set up your business" detail="Complete your profile, coverage and compliance review before customers can find you."/>
      <Card>
        <Text style={[styles.heading,{color:colors.text}]}>Prepare your verified listing</Text>
        <Text style={[styles.note,{color:colors.secondary}]}>Saving business details or submitting documents does not automatically publish your provider profile. Check the actual review status below.</Text>
      </Card>
      <Button title="1. Business details" onPress={()=>router.push('/(onboarding)/business' as never)}/>
      <Button title="2. Business GPS location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      <Button title="3. Services & coverage" tone="outline" onPress={()=>router.push('/(onboarding)/services' as never)}/>
      <Button title="4. Portfolio & verification uploads" tone="outline" onPress={()=>router.push('/(onboarding)/media' as never)}/>
      <Button title="5. Check verification status" tone="outline" onPress={()=>router.push('/(onboarding)/verification' as never)}/>
      <Button title="Continue to dashboard" tone="outline" onPress={()=>router.replace('/(tabs)/dashboard')}/>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.xxl,paddingBottom:spacing.xxl,gap:spacing.lg,flexGrow:1},
  heading:{fontSize:17,fontWeight:'800'},note:{fontSize:14,lineHeight:21}
});
