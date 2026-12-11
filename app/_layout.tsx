import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '@/providers/AuthProvider';
import { useAuth } from '@/providers/AuthProvider';
import { ThemeProvider, useTheme } from '@/constants/theme';
import { AuthMotionProvider, isInstantEntry } from '@/ui/AuthMotion';
function Navigation(){const {scheme,colors}=useTheme();const {ready,user}=useAuth();const [reduceMotion,setReduceMotion]=useState(false);useEffect(()=>{void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduceMotion);return()=>subscription.remove()},[]);if(!ready)return null;return <><StatusBar style={scheme==='dark'?'light':'dark'}/><Stack screenOptions={{headerShown:false,animation:reduceMotion?'none':'slide_from_right',contentStyle:{backgroundColor:colors.background}}}><Stack.Screen name="index"/><Stack.Protected guard={!user}><Stack.Screen name="(auth)"/></Stack.Protected><Stack.Protected guard={!!user}><Stack.Screen name="(onboarding)"/><Stack.Screen name="(tabs)" options={()=>isInstantEntry()?{animation:'none'}:{}}/><Stack.Screen name="assignments"/><Stack.Screen name="bookings"/><Stack.Screen name="enquiries"/><Stack.Screen name="leads"/><Stack.Screen name="events"/><Stack.Screen name="quotations"/><Stack.Screen name="conversations"/><Stack.Screen name="schedule"/></Stack.Protected></Stack></>}
export default function Layout() { return <SafeAreaProvider><ThemeProvider><AuthProvider><AuthMotionProvider><Navigation/></AuthMotionProvider></AuthProvider></ThemeProvider></SafeAreaProvider>; }
