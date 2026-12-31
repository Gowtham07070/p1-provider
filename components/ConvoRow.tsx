import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { previewText } from '@/services/chat-view.mjs';
import type { PartnerConversation } from '@/services/partner-messaging';
import { Icon, Logo, useTokens } from '@/ui';

const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** Today "10:24", yesterday "Yesterday", this week "Wed", older "28 Nov" (as in the customer app's Messages). */
export function listTime(value?:string|null,now=new Date()){
  const d=new Date(value??'');if(!Number.isFinite(d.getTime()))return '';
  const day=(x:Date)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const ago=Math.round((day(now)-day(d))/86_400_000);
  if(ago<=0)return `${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`;
  if(ago===1)return 'Yesterday';
  if(ago<7)return DAYS[d.getDay()]!;
  return `${d.getDate()} ${MONTHS[d.getMonth()]!}${d.getFullYear()!==now.getFullYear()?` ${d.getFullYear()}`:''}`;
}
/** Avatar colours are picked from the name so a customer keeps the same one everywhere (the customer app's palette). */
const AVATARS:[string,string][]=[['#A578A2','#4B2B52'],['#7FA6C9','#3A5A7E'],['#F0A63A','#B5521D'],['#E59C8F','#9E3E4F'],['#8FBF9F','#3F6E55'],['#C98FA8','#7A2E52'],['#C9B396','#6E5A45']];
export function avatarColors(name:string){
  const initial=name.trim().replace(/^the\s+/i,'')[0]?.toUpperCase()??'K';
  return {initial,colors:AVATARS[initial.charCodeAt(0)%AVATARS.length]!};
}

/**
 * One chat in Messages (and in Archived), WhatsApp style, the same row as the customer app's: avatar, name, time, the last message and the
 * unread count. A pinned chat shows a thumbtack by its count. With `onLongPress` the chat also offers its actions (pin, archive, block,
 * delete): a long press, or the screen reader's actions menu. `support`: the pinned Keystone Support row, with Keystone's logo, and the
 * name of the staff member who wrote last.
 */
export function ConvoRow({name,item,onPress,onLongPress,me,support,fallback}:{name:string;item:PartnerConversation|null;onPress:()=>void;onLongPress?:()=>void;me?:string;support?:boolean;fallback?:string}){
  const t=useTokens();
  const unread=Math.max(item?.unreadCount??0,0);
  const last=item?.lastMessage;
  const staff=support?item?.participants?.find(p=>p.role==='ADMIN'&&p.name?.trim()&&p.userId===last?.senderId)?.name?.trim():undefined;
  const said=last?previewText(item,me):'';
  const preview=said?(staff?`${staff}: ${said}`:said):fallback??'No messages yet';
  const time=listTime(last?.createdAt??(last?item?.updatedAt:null));
  const {initial,colors}=avatarColors(name);
  const pinned=Boolean(item?.pinned)&&!support;
  const label=[unread?`${name}, ${unread} unread`:name,pinned?'Pinned':''].filter(Boolean).join(', ');
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityRole="button" accessibilityLabel={label}
      accessibilityHint={onLongPress?'Long press for chat options':undefined}
      accessibilityActions={onLongPress?[{name:'longpress',label:'Chat options'}]:undefined}
      onAccessibilityAction={onLongPress?event=>{if(event.nativeEvent.actionName==='longpress')onLongPress()}:undefined}
      style={({pressed})=>[styles.row,pressed?{backgroundColor:t.press}:null]}>
      <LinearGradient colors={support?t.brandGradient:colors} start={{x:0.33,y:0}} end={{x:0.67,y:1}} style={styles.av}>
        {support?<Logo size={30} rounded={7}/>:<Text style={styles.avText}>{initial}</Text>}
      </LinearGradient>
      <View style={{flex:1,minWidth:0}}>
        <View style={styles.l1}>
          <Text numberOfLines={1} style={[styles.name,{color:t.ink}]}>{name}</Text>
          {/* As in WhatsApp, the time of a chat with unread messages is highlighted. */}
          {time?<Text style={[styles.time,{color:unread?t.link:t.tertiary,fontWeight:unread?'700':'400'}]}>{time}</Text>:null}
        </View>
        <View style={styles.l2}>
          <Text numberOfLines={1} style={[styles.preview,{color:unread?t.ink:t.secondary,fontWeight:unread?'600':'400'}]}>{preview}</Text>
          <View style={styles.marks}>
            {pinned?<Icon name="tack" size={15} color={t.tertiary} strokeWidth={2}/>:null}
            {unread?<View style={[styles.count,{backgroundColor:t.link}]}><Text style={[styles.countText,{color:t.onLink}]}>{unread>99?'99+':unread}</Text></View>:null}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:11,paddingHorizontal:14},
  av:{width:46,height:46,borderRadius:23,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  avText:{color:'#fff',fontSize:18,fontWeight:'700'},
  l1:{flexDirection:'row',justifyContent:'space-between',alignItems:'baseline',gap:8},
  name:{flexShrink:1,fontSize:16,lineHeight:22.08,fontWeight:'700'},
  time:{fontSize:14,lineHeight:19},
  l2:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:3,minHeight:20},
  preview:{flexShrink:1,fontSize:14,lineHeight:19.32},
  marks:{flexDirection:'row',alignItems:'center',gap:6},
  count:{minWidth:20,height:20,paddingHorizontal:6,borderRadius:10,alignItems:'center',justifyContent:'center'},
  countText:{fontSize:12,fontWeight:'700',lineHeight:16},
});
