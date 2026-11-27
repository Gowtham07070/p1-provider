import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useTheme } from '@/constants/theme';

type BarProps=Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];
type IconName=ComponentProps<typeof Ionicons>['name'];
const titles:Record<string,string>={dashboard:'Dashboard', enquiries:'Enquiries', assignments:'Assignments', messages:'Messages', profile:'Profile'};
const icons:Record<string,[IconName,IconName]>={
  dashboard:['grid','grid-outline'],
  enquiries:['file-tray-full','file-tray-full-outline'],
  assignments:['clipboard','clipboard-outline'],
  messages:['chatbubbles','chatbubbles-outline'],
  profile:['person','person-outline'],
};

/** Standardized real 72dp targets; not the navigator's clipped internal buttons. */
export function KeystoneBottomTabs({state,descriptors,emitter,navigateToTab,insets}:BarProps){
  const {colors}=useTheme();
  const bottom=Math.max(insets.bottom,Platform.OS==='android'?12:0);
  return <View accessibilityRole="tablist" style={{
    backgroundColor:colors.surface,borderTopWidth:1,borderTopColor:colors.border,
    height:88+bottom,paddingTop:6,paddingBottom:bottom,
    flexDirection:'row',alignItems:'stretch',
  }}>
    {state.routes.map((route,index)=>{
      const descriptor=descriptors[route.key];
      if(!descriptor||('href' in descriptor.options&&descriptor.options.href===null))return null;
      const focused=state.index===index;
      const label=titles[route.name]??descriptor.options.title??route.name;
      const color=focused?colors.primary:colors.secondary;
      const pair=icons[route.name]??['ellipse','ellipse-outline'];
      return <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{selected:focused}}
        accessibilityLabel={label} accessibilityHint={`Opens ${label}`}
        onPress={()=>{
          const event=emitter.emit({type:'tabPress',target:route.key,canPreventDefault:true});
          if(!focused&&!event.defaultPrevented)navigateToTab(route.key);
        }} onLongPress={()=>emitter.emit({type:'tabLongPress',target:route.key})}
        style={({pressed})=>({
          flex:1,minHeight:72,justifyContent:'center',alignItems:'center',
          gap:4,paddingVertical:4,paddingHorizontal:2,opacity:pressed?0.7:1,
        })}>
        <Ionicons name={focused?pair[0]:pair[1]} size={24} color={color}/>
        <Text numberOfLines={2} allowFontScaling style={{
          color,fontSize:11,fontWeight:'700',lineHeight:16,textAlign:'center',flexShrink:1,
        }}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}
