import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, LogBox } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider } from '@/providers/AuthProvider';
import { useAuth } from '@/providers/AuthProvider';
import { ThemeProvider, useTheme } from '@/constants/theme';
import { AuthMotionProvider, isInstantEntry } from '@/ui/AuthMotion';
import { KeyboardInsetRoot } from '@/ui/keyboard';
import { OfflineBar } from '@/ui/OfflineBar';
import { PushBridge } from '@/components/PushBridge';
/** Every signed-in route outside the groups, by its file path, so the guard really covers it. */
const PRIVATE_ROUTES=['assignments/index','assignments/[assignmentId]','bookings/[bookingId]','conversations/archived','conversations/[id]','enquiries/[inquiryId]','events/[eventId]','events/[eventId]/coordination','events/[eventId]/tasks/[taskId]','leads/index','leads/[id]','quotations/index','quotations/[quotationId]','quotations/create','capacity','schedule','tasks','notifications'];
// Hold the native splash (same background as the app) until the session is read and the first screen can draw, so the launch goes
// splash -> first screen with no blank frame in between. It fades out quickly once released.
// Automated UI tests (scripts/e2e-android.sh sets EXPO_PUBLIC_E2E=1): development warning banners would cover the buttons the tests tap.
if(__DEV__&&process.env.EXPO_PUBLIC_E2E==='1')LogBox.ignoreAllLogs(true);
void SplashScreen.preventAutoHideAsync().catch(()=>undefined);
SplashScreen.setOptions({duration:200,fade:true});
const tabsOptions=()=>isInstantEntry()?{animation:'none' as const}:{};
function Navigation(){const {scheme,colors}=useTheme();const {ready,user}=useAuth();const [reduceMotion,setReduceMotion]=useState(false);
  // Signing out: the guard drops the signed-in screens, but the router would open (auth) with no screen in it. Open welcome.
  const hadUser=useRef(!!user);
  useEffect(()=>{if(hadUser.current&&!user)setTimeout(()=>router.replace('/(auth)/welcome'),0);hadUser.current=!!user;},[user]);
  // Release the splash once the session is known; a failure elsewhere must never leave it on screen.
  useEffect(()=>{if(ready)SplashScreen.hide();},[ready]);
  useEffect(()=>{const safety=setTimeout(()=>SplashScreen.hide(),4000);return()=>clearTimeout(safety);},[]);useEffect(()=>{void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduceMotion);return()=>subscription.remove()},[]);if(!ready)return null;return <KeyboardInsetRoot style={{backgroundColor:colors.background}}><StatusBar style={scheme==='dark'?'light':'dark'}/><OfflineBar><Stack screenOptions={{headerShown:false,animation:reduceMotion?'none':'ios_from_right',animationDuration:320,gestureEnabled:true,contentStyle:{backgroundColor:colors.background}}}>
    {/* Guarded groups come first: when the session changes, the router falls back to the first screen it may show,
        so signing out lands on (auth) and signing in on (tabs) without a Redirect racing the guard. */}
    <Stack.Protected guard={!user}><Stack.Screen name="(auth)"/></Stack.Protected>
    <Stack.Protected guard={!!user}>
      <Stack.Screen name="(tabs)" options={tabsOptions}/>
      <Stack.Screen name="(onboarding)"/>
      {PRIVATE_ROUTES.map(name=><Stack.Screen key={name} name={name}/>)}
    </Stack.Protected>
    <Stack.Screen name="index"/>
  </Stack></OfflineBar><PushBridge/></KeyboardInsetRoot>}
export default function Layout() { return <SafeAreaProvider><ThemeProvider><AuthProvider><AuthMotionProvider><Navigation/></AuthMotionProvider></AuthProvider></ThemeProvider></SafeAreaProvider>; }
