import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChatActionsSheet } from '@/components/ChatActionsSheet';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { applyChatAction, chatActionError } from '@/services/chat-actions.mjs';
import { chatCache } from '@/services/chat-cache';
import { chatTitle, hasConversation, previewText } from '@/services/chat-view.mjs';
import { partnerMessaging, type ChatAction, type PartnerConversation } from '@/services/partner-messaging';
import { conversationTime } from '@/services/tab-view.mjs';
import { Avatar, Banner, Button, Group, LoadError, Screen, Skeleton, StateView, type, useTokens } from '@/ui';

/**
 * Archived chats, as in WhatsApp: reached from the Archived row at the top of Messages. A chat goes back to Messages by itself when a new
 * message arrives in it, or when it is unarchived here (long press). Block and delete work here too.
 */
export default function ArchivedChats(){
  const t=useTokens();const {user}=useAuth();
  const me=user?.id;
  const activeOwner=useRef(me);activeOwner.current=me;
  const [rows,setRows]=useState<PartnerConversation[]>([]);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [actionError,setActionError]=useState('');
  const [menuFor,setMenuFor]=useState<PartnerConversation|null>(null);
  // Older archived chats load 30 at a time, after the last one listed.
  const cursor=useRef<string|null>(null);
  const [hasMore,setHasMore]=useState(false),[moreBusy,setMoreBusy]=useState(false),[moreError,setMoreError]=useState('');
  const request=useRef(0);
  const load=useCallback(()=>{
    const id=++request.current;
    setBusy(true);setError('');setMoreError('');
    void partnerMessaging.archived().then(found=>{if(id===request.current){setRows(found);cursor.current=found.at(-1)?.cursor||null;setHasMore(found.length===30&&!!cursor.current)}})
      .catch(cause=>{if(id===request.current)setError(friendlyError(cause))})
      .finally(()=>{if(id===request.current)setBusy(false)});
  },[]);
  useFocusEffect(useCallback(()=>{load();return()=>{++request.current}},[load]));
  const loadMore=async()=>{
    const next=cursor.current;
    if(!next||!hasMore||busy||moreBusy)return;
    setMoreBusy(true);setMoreError('');
    try{
      const found=await partnerMessaging.archived(next);
      // A reload since then started the list again from another point.
      if(cursor.current!==next)return;
      setRows(current=>{const ids=new Set(current.map(row=>row.id));return [...current,...found.filter(row=>!ids.has(row.id))]});
      cursor.current=found.at(-1)?.cursor||null;setHasMore(found.length===30&&!!cursor.current);
    }catch(cause){if(cursor.current===next)setMoreError(friendlyError(cause))}
    finally{setMoreBusy(false)}
  };
  const act=async(item:PartnerConversation,key:ChatAction)=>{
    const owner=me;
    setActionError('');
    // A reload under way would put the chat back, so it is dropped, and its loading state with it.
    ++request.current;setBusy(false);
    setRows(current=>applyChatAction(current,item.id,key));
    // A deleted chat's messages leave the cache too, or they would show again the next time it opens.
    if(key==='delete'&&owner)chatCache.forget(owner,item.id);
    try{
      const result=await partnerMessaging.act(item.id,key);
      // Again, in case a read-ahead under way at the tap put it back.
      if(key==='delete'&&owner&&activeOwner.current===owner)chatCache.forget(owner,item.id);
      if(key==='unblock'&&result.blocked)setRows(current=>current.map(row=>row.id===item.id?{...row,blocked:result.blocked}:row));
    }catch(cause){setActionError(chatActionError(cause));load()}
  };
  const shown=rows.filter(hasConversation).map(row=>({...row,archived:true}));
  return <Screen header={{kind:'back',backLabel:'Messages',title:'Archived'}}>
    <Text style={[type.sub,{color:t.secondary,marginHorizontal:4}]}>These chats stay archived until a new message arrives in them. Long press a chat to unarchive it.</Text>
    {actionError?<View style={{marginTop:12}}><Banner tone="bad" icon="alert">{actionError}</Banner></View>:null}
    {busy&&!rows.length?<View style={{gap:12,marginTop:12}}><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/></View>
      :error&&!rows.length?<LoadError title="Archived chats didn’t load" error={error} onRetry={load}/>
      :!shown.length?<StateView icon="archive" title="No archived chats" body="Long press a chat in Messages and choose Archive chat to keep it here."/>
      :<View style={{marginTop:12}}><Group inset={78}>
        {shown.map(item=>{
          const title=chatTitle(item,me),preview=previewText(item,me),unread=Math.max(item.unreadCount||0,0);
          const when=item.updatedAt?conversationTime(item.updatedAt):'';
          return <Pressable key={item.id} onPress={()=>router.push(`/conversations/${encodeURIComponent(item.id)}` as never)} onLongPress={()=>setMenuFor(item)} delayLongPress={350}
            accessibilityRole="button" accessibilityLabel={`${title}, archived, ${unread?`${unread} unread, `:''}${preview}, ${when}`} accessibilityHint="Long press for unarchive, block and delete"
            accessibilityActions={[{name:'longpress',label:'Chat options'}]} onAccessibilityAction={event=>{if(event.nativeEvent.actionName==='longpress')setMenuFor(item)}}>
            {({pressed})=><View style={[styles.row,pressed&&{backgroundColor:t.press}]}>
              <Avatar label={title} seed={item.id} size={52}/>
              <View style={styles.body}>
                <View style={styles.top}>
                  <Text numberOfLines={1} style={[type.bodyStrong,styles.title,{color:t.ink}]}>{title}</Text>
                  <Text style={[styles.when,{color:t.tertiary}]}>{when}</Text>
                </View>
                <Text numberOfLines={1} style={[type.sub,{color:t.secondary}]}>{preview}</Text>
              </View>
            </View>}
          </Pressable>;
        })}
      </Group></View>}
    {(hasMore||moreError)&&(rows.length||!busy&&!error)?<View style={{gap:10,marginTop:14}}>
      {moreError?<Banner tone="bad" icon="alert">{moreError}</Banner>:null}
      <Button label={moreBusy?'Loading…':'Show older chats'} variant="secondary" busy={moreBusy} disabled={busy} onPress={()=>void loadMore()}/>
    </View>:null}
    {menuFor?<ChatActionsSheet item={menuFor} name={chatTitle(menuFor,me)} onClosed={()=>setMenuFor(null)} onAction={key=>void act(menuFor,key)}/>:null}
  </Screen>;
}

const styles=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12,paddingHorizontal:14},
  body:{flex:1,minWidth:0,gap:3,justifyContent:'center'},
  top:{flexDirection:'row',alignItems:'center',gap:8},
  title:{flex:1,minWidth:0},
  when:{fontSize:12.5},
});
