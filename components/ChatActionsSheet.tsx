import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { chatActionConfirm, chatActions } from '@/services/chat-actions.mjs';
import type { ChatAction, PartnerConversation } from '@/services/partner-messaging';
import { BottomSheet, Icon, type, useTokens } from '@/ui';

/**
 * The chat actions of a long press in Messages, WhatsApp style: pin, archive, block and delete, in a sheet titled with the chat's name.
 * Block and delete are asked about first (what they do, and that the booking and Keystone's record stay); the others act at once.
 * `onAction` gets the chosen action once the sheet has gone (and, for block and delete, once the partner has confirmed).
 */
export function ChatActionsSheet({item,name,onClosed,onAction}:{item:Pick<PartnerConversation,'id'|'type'>&Partial<Pick<PartnerConversation,'pinned'|'archived'|'blocked'>>;name:string;onClosed:()=>void;onAction:(key:ChatAction)=>void}){
  const t=useTokens();
  const actions=chatActions(item,name);
  const choose=(key:ChatAction)=>{
    const ask=chatActionConfirm(key,name);
    if(!ask){onAction(key);return}
    Alert.alert(ask.title,ask.message,[{text:'Cancel',style:'cancel'},{text:ask.confirm,style:'destructive',onPress:()=>onAction(key)}]);
  };
  return (
    <BottomSheet title="Chat options" closeLabel="Close chat options" onClosed={onClosed}
      header={<Text accessibilityRole="header" numberOfLines={1} style={[type.section,styles.name,{color:t.ink}]}>{name}</Text>}>
      {dismiss=>(
        <View style={styles.list}>
          {actions.map(action=>(
            <Pressable key={action.key} onPress={()=>{dismiss(()=>choose(action.key))}} accessibilityRole="button" accessibilityLabel={action.label}
              style={({pressed})=>[styles.row,{backgroundColor:pressed?t.press:'transparent'}]}>
              <Icon name={action.icon} size={21} color={action.destructive?t.danger:t.secondary} strokeWidth={1.9}/>
              <Text style={[type.bodyStrong,{flex:1,color:action.destructive?t.danger:t.ink}]}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

const styles=StyleSheet.create({
  name:{paddingHorizontal:20,paddingBottom:8},
  list:{paddingHorizontal:12,paddingBottom:12,gap:2},
  row:{flexDirection:'row',alignItems:'center',gap:14,minHeight:54,paddingHorizontal:12,paddingVertical:8,borderRadius:14},
});
