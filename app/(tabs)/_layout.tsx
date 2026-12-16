import { Tabs } from 'expo-router';
import { useTheme } from '@/constants/theme';
import { TabBar } from '@/ui';
import { motionReduced } from '@/ui/AuthMotion';
import { tokens } from '@/ui/tokens';

// Visible tabs follow the v2 design: Today, Leads, Bookings, Messages, Business.
// Secondary work routes stay reachable from Today, without a tab of their own.
// Switching tabs cross-fades quickly (Material "fade through"): tabs are peers, so nothing slides as if one came after another.
const TAB_FADE={animation:'fade' as const,transitionSpec:{animation:'timing' as const,config:{duration:150}}};
export default function TabsLayout(){const {scheme}=useTheme();return <Tabs tabBar={props=><TabBar {...props}/>} screenOptions={{headerShown:false,sceneStyle:{backgroundColor:tokens[scheme].foundation},...(motionReduced()?{animation:'none' as const}:TAB_FADE)}}><Tabs.Screen name="dashboard" options={{title:'Today'}}/><Tabs.Screen name="enquiries" options={{title:'Leads'}}/><Tabs.Screen name="bookings" options={{title:'Bookings'}}/><Tabs.Screen name="messages" options={{title:'Messages'}}/><Tabs.Screen name="profile" options={{title:'Business'}}/></Tabs>}
