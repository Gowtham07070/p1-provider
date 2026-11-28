import { Tabs } from 'expo-router';
import { useTheme } from '@/constants/theme';
import { TabBar } from '@/ui';
import { tokens } from '@/ui/tokens';

// Visible tabs follow the v2 design: Today, Leads, Bookings, Messages, Business.
// Secondary work routes stay reachable from Today, without a tab of their own.
export default function TabsLayout(){const {scheme}=useTheme();return <Tabs tabBar={props=><TabBar {...props}/>} screenOptions={{headerShown:false,sceneStyle:{backgroundColor:tokens[scheme].foundation}}}><Tabs.Screen name="dashboard" options={{title:'Today'}}/><Tabs.Screen name="enquiries" options={{title:'Leads'}}/><Tabs.Screen name="bookings" options={{title:'Bookings'}}/><Tabs.Screen name="messages" options={{title:'Messages'}}/><Tabs.Screen name="profile" options={{title:'Business'}}/><Tabs.Screen name="assignments" options={{href:null}}/><Tabs.Screen name="tasks" options={{href:null}}/><Tabs.Screen name="quotations" options={{href:null}}/></Tabs>}
