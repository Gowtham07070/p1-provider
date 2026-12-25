import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, Appearance } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { syncNativeTheme, syncSystemNavigationBar } from '@/services/native-appearance';

export type AppearancePreference = 'light' | 'dark' | 'system';
type ColorSchemeName = 'light' | 'dark' | null;
const light = { background:'#FFFFFF',surface:'#FFFFFF',primary:'#13777B',gold:'#D5AC68',goldText:'#8A6420',text:'#18181B',secondary:'#52525B',border:'#D9E9E7',danger:'#A13D3D',success:'#35745E',warning:'#8A6429',overlay:'#00000088',onPrimary:'#FFFFFF',softPrimary:'#E5F3F2',softGold:'#F7F0E0',input:'#FFFFFF' } as const;
const dark = { background:'#000000',surface:'#202024',primary:'#6BD5D1',gold:'#E4C58E',goldText:'#E4C58E',text:'#F4F4F5',secondary:'#B3B3B8',border:'#3A3A40',danger:'#F19A9A',success:'#8FCDB4',warning:'#E0BD7F',overlay:'#000000AA',onPrimary:'#000000',softPrimary:'#173836',softGold:'#3D3528',input:'#29292E' } as const;
export type ThemeColors = { [K in keyof typeof light]: string };
export const palettes = { light, dark } as const;
/** @deprecated Use useTheme().colors in rendered UI. */
export const colors = { ...light, navy:light.primary,navy2:light.primary,card:light.surface,muted:light.secondary,error:light.danger } as const;
export const spacing = { xs:4,sm:8,md:12,lg:16,xl:20,xxl:24,xxxl:32 } as const;
export const radius = { sm:10,md:14,lg:18,pill:999 } as const;
export const typography = { title:28,heading:19,body:15,label:13,caption:11 } as const;
type ThemeValue = { colors:ThemeColors;scheme:'light'|'dark';preference:AppearancePreference;setPreference:(value:AppearancePreference)=>void;ready:boolean };
const ThemeContext = createContext<ThemeValue|null>(null);
const preferenceKey='keystone.partner.appearance';
export function ThemeProvider({children}:{children:React.ReactNode}){const [preference,setPreferenceState]=useState<AppearancePreference>('system');const [deviceScheme,setDeviceScheme]=useState<ColorSchemeName>(Appearance.getColorScheme());const [ready,setReady]=useState(false);useEffect(()=>{const subscription=Appearance.addChangeListener(({colorScheme})=>setDeviceScheme(colorScheme));SecureStore.getItemAsync(preferenceKey).then((value)=>{if(value==='light'||value==='dark'||value==='system')setPreferenceState(value)}).finally(()=>setReady(true));return()=>subscription.remove()},[]);const setPreference=(value:AppearancePreference)=>{setPreferenceState(value);void SecureStore.setItemAsync(preferenceKey,value)};const scheme=preference==='system'?(deviceScheme==='dark'?'dark':'light'):preference;const value=useMemo(()=>({colors:palettes[scheme],scheme,preference,setPreference,ready}),[scheme,preference,ready]);
  // Android's navigation bar (back / home / recent apps) follows the app's theme, not the phone's; re-applied when the app returns.
  useEffect(()=>{const sync=()=>syncSystemNavigationBar(scheme==='dark',palettes[scheme].background);sync();const subscription=AppState.addEventListener('change',state=>{if(state==='active')sync()});return()=>subscription.remove()},[scheme]);
  useEffect(()=>{if(ready)syncNativeTheme(preference)},[preference,ready]);return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>}
export function useTheme(){const value=useContext(ThemeContext);if(!value)throw new Error('ThemeProvider is required');return value}
