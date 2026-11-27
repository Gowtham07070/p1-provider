import { router } from 'expo-router';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/common/UI';
import { radius, spacing, useTheme } from '@/constants/theme';

export default function Welcome(){
  const {colors}=useTheme();
  return <SafeAreaView style={[styles.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <View style={styles.hero}>
      <Image source={require('../../assets/keystone-provider-logo.png')} style={styles.mark} contentFit="contain"
        accessibilityLabel="Keystone Events official symbol, Partner teal variant"/>
      <Text style={[styles.brand,{color:colors.text}]}>Keystone Partner</Text>
      <Text style={[styles.tag,{color:colors.secondary}]}>Your business workspace for exceptional events.</Text>
    </View>
    <View style={styles.actions}>
      <Button title="Create partner account" onPress={()=>router.push('/(auth)/register')} tone="gold"/>
      <Button title="Partner sign in" onPress={()=>router.push('/(auth)/login')}/>
    </View>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1,padding:spacing.xxl},
  hero:{flex:1,justifyContent:'center',alignItems:'center',gap:spacing.lg},
  mark:{width:120,height:120,borderRadius:radius.lg},
  brand:{fontSize:30,fontWeight:'900'},tag:{fontSize:16,lineHeight:23,textAlign:'center',maxWidth:340},
  actions:{gap:spacing.md},
});
