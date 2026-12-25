import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations } from '@/realtime/conversations';
import { friendlyError } from '@/services/api';
import { chatCache } from '@/services/chat-cache';
import { partnerMessaging, type PartnerConversation } from '@/services/partner-messaging';
import { chatTitle, previewText } from '@/services/chat-view.mjs';
import { conversationKind, conversationTime } from '@/services/tab-view.mjs';
import { Avatar, Banner, Button, Chip, ChipRow, Field, Group, Icon, Loadable, Screen, Skeleton, StateView, type, useTokens, LoadError } from '@/ui';

/**
 * Messages (v2): the conversations Keystone has authorised this partner to join, newest first, with unread counts. Updates arrive live
 * (and every 30 s as a fallback); older conversations load at the end.
 */
export default function PartnerMessages(){
  const t=useTokens();const {user}=useAuth();
  // Opens with the chats as last seen (instant, like WhatsApp), then refreshes.
  const [rows,setRows]=useState<PartnerConversation[]>(()=>chatCache.list(user?.id)??[]);
  const [busy,setBusy]=useState(()=>!chatCache.list(user?.id));
  // Keep the list for next time, and read the newest chats ahead so tapping one opens it fully drawn.
  useEffect(()=>{
    if(!user?.id||busy)return;
    chatCache.setList(user.id,rows);
    chatCache.prefetch(user.id,rows.map(row=>row.id));
  },[user?.id,rows,busy]);
  const [moreBusy,setMoreBusy]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState('');
  const [moreError,setMoreError]=useState('');
  const [reload,setReload]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const cursor=useRef<string|null>(null);
  const activeOwner=useRef(user?.id);activeOwner.current=user?.id;
  const refreshLock=useRef(false),lastRealtimeRefresh=useRef(0);
  const [live,setLive]=useState(false);
  useFocusEffect(useCallback(()=>{
    const abort=new AbortController(),owner=user?.id;
    setBusy(true);setError('');setMoreError('');setMoreBusy(false);cursor.current=null;setHasMore(false);
    if(!owner){setRows([]);setBusy(false);return()=>abort.abort()}
    void partnerMessaging.list(undefined,abort.signal).then(result=>{
      if(abort.signal.aborted||activeOwner.current!==owner)return;
      setRows(result);cursor.current=result.at(-1)?.cursor||null;setHasMore(result.length===30&&!!cursor.current);
    }).catch(cause=>{if(!abort.signal.aborted&&activeOwner.current===owner)setError(friendlyError(cause))})
      .finally(()=>{if(!abort.signal.aborted){setBusy(false);setRefreshing(false)}});
    return()=>abort.abort();
  },[user?.id,reload]));
  const refresh=()=>{setRefreshing(true);setReload(x=>x+1)};
  const watchIds=rows.slice(0,30).map(row=>row.id).join('|');
  useFocusEffect(useCallback(()=>{
    if(!user?.id)return;
    const owner=user.id;
    const refreshFromRealtime=()=>{
      if(activeOwner.current!==owner||refreshLock.current||Date.now()-lastRealtimeRefresh.current<750)return;
      lastRealtimeRefresh.current=Date.now();refreshLock.current=true;
      void partnerMessaging.list().then(next=>{
        if(activeOwner.current===owner){
          setRows(next);cursor.current=next.at(-1)?.cursor||null;setHasMore(next.length===30&&!!cursor.current);
        }
      }).finally(()=>{refreshLock.current=false}).catch(()=>undefined);
    };
    const handlers=watchIds.split('|').filter(Boolean).map(id=>watchConversation(owner,id,{
      onMessage:refreshFromRealtime,onEdited:refreshFromRealtime,onWithdrawn:refreshFromRealtime,
      onModerated:refreshFromRealtime,onRead:refreshFromRealtime,onSystem:refreshFromRealtime,
      onReconcile:refreshFromRealtime,onAccessRevoked:refreshFromRealtime,
      onStatus:status=>setLive(status==='online'),
    }));
    const lifecycle=AppState.addEventListener('change',state=>{if(state==='active'){resumeConversations();refreshFromRealtime()}else if(state==='background')pauseConversations()});
    const fallback=setInterval(()=>{if(AppState.currentState==='active')refreshFromRealtime()},30000);
    return()=>{handlers.forEach(remove=>remove());lifecycle.remove();clearInterval(fallback);setLive(false)};
  },[user?.id,watchIds]));

  const loadMore=async()=>{
    const next=cursor.current,owner=user?.id;
    if(!next||!hasMore||busy||moreBusy||!owner)return;
    setMoreBusy(true);setMoreError('');
    try{
      const data=await partnerMessaging.list(next);
      if(activeOwner.current!==owner)return;
      setRows(prev=>{
        const ids=new Set(prev.map(row=>row.id));
        return [...prev,...data.filter(row=>!ids.has(row.id))];
      });
      cursor.current=data.at(-1)?.cursor||null;setHasMore(data.length===30&&!!cursor.current);
    }catch(cause){if(activeOwner.current===owner)setMoreError(friendlyError(cause))}
    finally{setMoreBusy(false)}
  };
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState<ChatFilter>('ALL');
  const me=user?.id;
  const totalUnread=useMemo(()=>rows.reduce((sum,item)=>sum+Math.max(item.unreadCount||0,0),0),[rows]);
  const counts=useMemo(()=>({ALL:rows.length,UNREAD:rows.filter(r=>(r.unreadCount||0)>0).length,BOOKING:rows.filter(r=>chatGroup(r.type)==='BOOKING').length,
    EVENT:rows.filter(r=>chatGroup(r.type)==='EVENT').length,SUPPORT:rows.filter(r=>chatGroup(r.type)==='SUPPORT').length}),[rows]);
  const shown=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return rows.filter(r=>(filter==='ALL'||(filter==='UNREAD'?(r.unreadCount||0)>0:chatGroup(r.type)===filter))
      &&(!q||[chatTitle(r,me),previewText(r,me),conversationKind(r.type)].some(v=>v.toLowerCase().includes(q))));
  },[rows,filter,search,me]);
  return <Screen tabs header={{kind:'root',title:'Messages',sub:!rows.length?'Customers and event teams':totalUnread?`${totalUnread} unread ${totalUnread===1?'message':'messages'}`:live?'All caught up':'Customers and event teams',right:<NotificationBell filled/>,icon:'chat'}}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]}/>}>
    {rows.length?<>
      <Field label="Search chats" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search chats"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing"/>
      <View style={{marginTop:10,marginBottom:4}}>
        <ChipRow>{CHAT_FILTERS.filter(([value])=>value==='ALL'||value==='UNREAD'||counts[value]>0).map(([value,label])=>
          <Chip key={value} label={label} count={value==='ALL'?undefined:counts[value]} selected={filter===value} onPress={()=>setFilter(value)}/>)}</ChipRow>
      </View>
    </>:null}
    <Loadable loading={busy&&!rows.length} skeleton={<View style={{gap:12,marginTop:8}}><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/></View>}>{()=>(
      error&&!rows.length?<LoadError title="Messages didn’t load" error={error} onRetry={refresh} />
      :!rows.length?<StateView icon="chat" title="No conversations yet"
          body="Conversations appear once Keystone adds you to an event, a booking or a support thread. A lead invitation alone does not open a chat with the customer."/>
      :<>
        {error?<View style={{marginBottom:12}}><Banner tone="warn" icon="alert">{error}</Banner></View>:null}
        {shown.length?<View style={{marginTop:10}}><Group inset={78}>
          {shown.map(item=>{
            const title=chatTitle(item,me);
            const preview=previewText(item,me);
            const unread=Math.max(item.unreadCount||0,0);
            const when=item.updatedAt?conversationTime(item.updatedAt):'';
            const icon=chatGroup(item.type)==='EVENT'?'users':chatGroup(item.type)==='SUPPORT'?'lifebuoy':null;
            return <Pressable key={item.id} onPress={()=>router.push(`/conversations/${encodeURIComponent(item.id)}` as never)} accessibilityRole="button"
              accessibilityLabel={`${title}, ${conversationKind(item.type)}, ${unread?`${unread} unread, `:''}${preview}, ${when}`}>
              {({pressed})=><View style={[styles.row,pressed&&{backgroundColor:t.press}]}>
                <Avatar label={title} icon={icon} seed={item.id} size={52}/>
                <View style={styles.body}>
                  <View style={styles.top}>
                    <Text numberOfLines={1} style={[type.bodyStrong,styles.title,{color:t.ink}]}>{title}</Text>
                    <Text style={[styles.when,{color:unread?t.link:t.tertiary,fontWeight:unread?'700':'400'}]}>{when}</Text>
                  </View>
                  <View style={styles.top}>
                    <Text numberOfLines={1} style={[type.sub,styles.title,{color:unread?t.ink:t.secondary,fontWeight:unread?'600':'400'}]}>{preview}</Text>
                    {item.muted?<Icon name="bell" size={14} color={t.tertiary}/>:null}
                    {unread?<View style={[styles.unread,{backgroundColor:t.link}]}><Text style={[styles.unreadText,{color:t.onLink}]}>{unread>99?'99+':unread}</Text></View>:null}
                  </View>
                </View>
              </View>}
            </Pressable>;
          })}
        </Group></View>:<StateView icon="search" title="No matching chats" body="Try another name or word, or pick a different filter."
            actionLabel="Clear search and filters" onAction={()=>{setFilter('ALL');setSearch('')}}/>}
        {hasMore||moreError?<View style={{gap:10,marginTop:14}}>
          {moreError?<Banner tone="bad" icon="alert">{moreError}</Banner>:null}
          <Button label={moreBusy?'Loading…':'Show older conversations'} variant="secondary" busy={moreBusy} onPress={()=>void loadMore()}/>
        </View>:null}
      </>)}</Loadable>
    <View style={styles.footRow}>
      <Icon name="lock" size={14} color={t.tertiary}/>
      <Text style={[type.foot,{color:t.secondary,flex:1}]}>Only people in a chat can read it. Phone numbers and links open up once Keystone confirms the booking.</Text>
    </View>
  </Screen>;
}

type ChatFilter='ALL'|'UNREAD'|'BOOKING'|'EVENT'|'SUPPORT';
const CHAT_FILTERS:readonly [ChatFilter,string][]=[['ALL','All'],['UNREAD','Unread'],['BOOKING','Bookings'],['EVENT','Events'],['SUPPORT','Support']];
/** Which filter a chat falls under. */
function chatGroup(type?:string|null):Exclude<ChatFilter,'ALL'|'UNREAD'>|'OTHER'{
  const kind=String(type??'').toUpperCase();
  if(kind==='BOOKING_DIRECT')return 'BOOKING';
  if(kind==='EVENT_COORDINATION'||kind==='SHARED_EVENT')return 'EVENT';
  if(kind==='CUSTOMER_SUPPORT'||kind==='CUSTOMER_ADMIN'||kind==='DISPUTE')return 'SUPPORT';
  return 'OTHER';
}

const styles=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12,paddingHorizontal:14},
  body:{flex:1,minWidth:0,gap:3,justifyContent:'center'},
  top:{flexDirection:'row',alignItems:'center',gap:8},
  title:{flex:1,minWidth:0},
  when:{fontSize:12.5},
  unread:{minWidth:22,height:22,borderRadius:11,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
  unreadText:{fontSize:12,fontWeight:'700'},
  footRow:{flexDirection:'row',gap:8,alignItems:'flex-start',marginTop:18},
});
