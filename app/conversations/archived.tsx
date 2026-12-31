import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChatActionsSheet } from '@/components/ChatActionsSheet';
import { ConvoRow } from '@/components/ConvoRow';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { applyChatAction, chatActionError } from '@/services/chat-actions.mjs';
import { chatCache } from '@/services/chat-cache';
import { chatTitle, hasConversation } from '@/services/chat-view.mjs';
import { partnerMessaging, type ChatAction, type PartnerConversation } from '@/services/partner-messaging';
import { Banner, Button, Group, LoadError, Screen, Skeleton, StateView, useTokens } from '@/ui';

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
  const shown=rows.filter(row=>row.type!=='CUSTOMER_SUPPORT'&&hasConversation(row)).map(row=>({...row,archived:true}));
  const navigating=useRef(false);
  useFocusEffect(useCallback(()=>{navigating.current=false},[]));
  const open=(id:string)=>{if(navigating.current)return;navigating.current=true;router.push(`/conversations/${encodeURIComponent(id)}` as never)};
  return <Screen header={{kind:'back',backLabel:'Messages',title:'Archived'}}>
    <Text style={[styles.note,{color:t.secondary}]}>New messages bring them back · long press to unarchive</Text>
    {actionError?<View style={{marginTop:12}}><Banner tone="bad" icon={null} action={<Button label="OK" variant="ghost" size="sm" onPress={()=>setActionError('')}/>}>{actionError}</Banner></View>:null}
    {busy&&!rows.length?<View accessibilityLabel="Loading conversations" accessibilityRole="progressbar" style={{marginTop:12}}><Group inset={72}>{[0,1].map(i=><View key={i} style={styles.row}><Skeleton width={46} height={46} radius={23}/><View style={{flex:1,gap:8}}><Skeleton width="55%" height={14}/><Skeleton width="82%" height={12}/></View></View>)}</Group></View>
      :error&&!rows.length?<LoadError title="Archived chats didn’t load" error={error} onRetry={load}/>
      :!shown.length?<StateView icon="archive" title="No archived chats" body="Long press a chat to archive it"/>
      :<Group inset={72} style={{marginTop:12}}>{shown.map(item=><ConvoRow key={item.id} name={chatTitle(item,me)} item={item} me={me} onPress={()=>open(item.id)} onLongPress={()=>setMenuFor(item)}/>)}</Group>}
    {(hasMore||moreError)&&(rows.length||!busy&&!error)?<View style={{gap:10,marginTop:12}}>
      {moreError?<Banner tone="bad" icon={null}>{moreError}</Banner>:null}
      <Button label={moreBusy?'Loading…':'Load earlier conversations'} variant="secondary" busy={moreBusy} disabled={busy} onPress={()=>void loadMore()}/>
    </View>:null}
    {menuFor?<ChatActionsSheet item={menuFor} name={chatTitle(menuFor,me)} onClosed={()=>setMenuFor(null)} onAction={key=>void act(menuFor,key)}/>:null}
  </Screen>;
}

const styles=StyleSheet.create({
  note:{fontSize:14,lineHeight:19,marginTop:4,marginHorizontal:4},
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:11,paddingHorizontal:14},
});
