import { router } from 'expo-router';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, ScreenHeader } from '@/components/common/UI';
import { AppearancePreference, radius, spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';

export default function Profile(){
  const {user,signOut}=useAuth(),{colors,preference,setPreference}=useTheme();
  const signOutPrompt=()=>Alert.alert('Sign out','Do you want to sign out of Keystone Partner?',[
    {text:'Cancel',style:'cancel'},
    {text:'Sign out',style:'destructive',onPress:()=>void signOut()},
  ]);
  return <SafeAreaView style={[styles.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <ScrollView contentContainerStyle={styles.content}>
      <ScreenHeader title="My business" detail="Manage your Keystone Partner profile, compliance and location."/>
      <View style={[styles.avatar,{backgroundColor:colors.primary}]}>
        <Text style={[styles.initial,{color:colors.onPrimary}]}>{(user?.fullName||user?.name||'K')[0]}</Text>
      </View>
      <Text style={[styles.name,{color:colors.text}]}>{user?.fullName||user?.name||'Keystone Partner'}</Text>
      <Text style={{color:colors.secondary}}>{user?.email}</Text>
      <Card>
        <Text style={[styles.caption,{color:colors.secondary}]}>PROVIDER ACCOUNT</Text>
        <Text style={[styles.body,{color:colors.text}]}>{user?.phone||'Phone number not set'}</Text>
        <Text style={[styles.note,{color:colors.secondary}]}>Your business appears in customer discovery only after verification and publication.</Text>
      </Card>
      <Button title="Verification & listing status" onPress={()=>router.push('/(onboarding)/verification' as never)}/>
      <Button title="Set business GPS location" tone="outline" onPress={()=>router.push('/(onboarding)/location' as never)}/>
      <Button title="Edit business details" tone="outline" onPress={()=>router.push('/(onboarding)/business' as never)}/>
      <Button title="Manage services & coverage" tone="outline" onPress={()=>router.push('/(onboarding)/services' as never)}/>
      <Button title="Portfolio photos" tone="outline" onPress={()=>router.push('/(onboarding)/media?purpose=portfolio' as never)}/>
      <Button title="Messages" tone="outline" onPress={()=>router.push('/(tabs)/messages' as never)}/>
      <Button title="Booking status" tone="outline" onPress={()=>router.push('/(tabs)/bookings' as never)}/>
      <Text style={[styles.heading,{color:colors.text}]}>Appearance</Text>
      <View style={styles.choices}>{(['system','light','dark'] as AppearancePreference[]).map(mode=>
        <Pressable key={mode} accessibilityRole="radio" accessibilityState={{selected:preference===mode}}
          onPress={()=>setPreference(mode)} style={[styles.choice,{backgroundColor:colors.surface,borderColor:preference===mode?colors.primary:colors.border}]}>
          <Text style={{color:colors.text,fontWeight:'700',textTransform:'capitalize'}}>{mode}</Text>
        </Pressable>)}
      </View>
      <Button title="Sign out" tone="outline" onPress={signOutPrompt}/>
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.xl,gap:spacing.md,paddingBottom:spacing.xxl},
  avatar:{width:68,height:68,borderRadius:34,alignItems:'center',justifyContent:'center'},
  initial:{fontSize:28,fontWeight:'800'},name:{fontSize:24,fontWeight:'800'},
  heading:{fontSize:18,fontWeight:'800',marginTop:spacing.sm},
  choices:{flexDirection:'row',gap:spacing.sm},
  choice:{minHeight:46,flex:1,borderWidth:1,borderRadius:radius.md,alignItems:'center',justifyContent:'center'},
  caption:{fontSize:12,fontWeight:'800'},body:{fontSize:16},note:{fontSize:13,lineHeight:20},
});
