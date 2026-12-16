import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations } from '@/realtime/conversations';
import { friendlyError } from '@/services/api';
import { partnerMessaging, type PartnerConversation } from '@/services/partner-messaging';
import { conversationTitle } from '@/services/provider-readiness.mjs';
import { conversationKind, conversationTime } from '@/services/tab-view.mjs';
import { Banner, Button, Cell, Group, Loadable, Screen, Skeleton, StateView, StatPill, StatRow, type, useTokens } from '@/ui';

/**
 * Messages (v2): the conversations Keystone has authorised this partner to join, newest first, with unread counts. Updates arrive live
 * (and every 30 s as a fallback); older conversations load at the end.
 */
export default function PartnerMessages(){
  const t=useTokens();const {user}=useAuth();
  const [rows,setRows]=useState<PartnerConversation[]>([]);
  const [busy,setBusy]=useState(true);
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
  const totalUnread=useMemo(()=>rows.reduce((sum,item)=>sum+Math.max(item.unreadCount||0,0),0),[rows]);
  return <Screen tabs header={{kind:'root',title:'Messages',sub:'Customers and event teams',right:<NotificationBell filled/>,icon:'chat',
    summary:<StatRow>
      <StatPill label={live?'Live':'Syncing'} tone={live?'ok':'neutral'} icon={live?'check':'refresh'}/>
      <StatPill value={totalUnread} label="Unread" tone={totalUnread?'brand':'neutral'} icon="chat"/>
      <StatPill value={rows.length} label={rows.length===1?'Conversation':'Conversations'} tone="neutral"/>
    </StatRow>}}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]}/>}>
    <Loadable loading={busy&&!rows.length} skeleton={<View style={{gap:12,marginTop:8}}><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/></View>}>{()=>(
      error&&!rows.length?<StateView icon="alert" tone="bad" title="Messages didn’t load" body={error} actionLabel="Try again" onAction={refresh}/>
      :!rows.length?<StateView icon="chat" title="No conversations yet"
          body="Conversations appear once Keystone adds you to an event, a booking or a support thread. A lead invitation alone does not open a chat with the customer."/>
      :<>
        {error?<View style={{marginBottom:12}}><Banner tone="warn" icon="alert">{error}</Banner></View>:null}
        <Group>
          {rows.map(item=>{
            const title=conversationTitle(item);
            const preview=item.lastMessage?.body?.trim()||'No messages yet';
            const unread=Math.max(item.unreadCount||0,0);
            const when=item.updatedAt?conversationTime(item.updatedAt):'';
            return <Cell key={item.id} icon="chat" title={title}
              sub={`${[conversationKind(item.type),when].filter(Boolean).join(' · ')}\n${preview.replace(/\s+/g,' ').slice(0,90)}`}
              trailing={unread?<View style={[styles.unread,{backgroundColor:t.link}]}><Text style={styles.unreadText}>{unread>99?'99+':unread}</Text></View>:undefined}
              accessibilityLabel={`${title}, ${unread?`${unread} unread, `:''}${preview}`}
              onPress={()=>router.push(`/conversations/${encodeURIComponent(item.id)}` as never)}/>;
          })}
        </Group>
        {hasMore||moreError?<View style={{gap:10,marginTop:14}}>
          {moreError?<Banner tone="bad" icon="alert">{moreError}</Banner>:null}
          <Button label={moreBusy?'Loading…':'Show older conversations'} variant="secondary" busy={moreBusy} onPress={()=>void loadMore()}/>
        </View>:null}
      </>)}</Loadable>
    <Text style={[type.foot,{color:t.secondary,marginTop:18}]}>You only see conversations you are part of. Direct customer contact opens once Keystone confirms the booking.</Text>
  </Screen>;
}

const styles=StyleSheet.create({
  unread:{minWidth:24,height:24,borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
  unreadText:{color:'#FFFFFF',fontSize:12,fontWeight:'700'},
});
