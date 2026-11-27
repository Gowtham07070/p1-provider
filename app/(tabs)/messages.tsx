import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Empty, ErrorState, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { radius, spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations } from '@/realtime/conversations';
import { friendlyError } from '@/services/api';
import { partnerMessaging, type PartnerConversation } from '@/services/partner-messaging';
import { conversationTitle } from '@/services/provider-readiness.mjs';

export default function PartnerMessages(){
  const {colors}=useTheme();const {user}=useAuth();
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
  if(busy&&!rows.length)return <Loading label="Loading your conversations…"/>;
  if(error&&!rows.length)return <ErrorState message={error} onRetry={refresh}/>;
  return <SafeAreaView edges={['top']} style={[styles.safe,{backgroundColor:colors.background}]}>
    <FlatList data={rows} keyExtractor={row=>row.id} contentContainerStyle={styles.list}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary}/>}
      ItemSeparatorComponent={()=><View style={{height:spacing.sm}}/>}
      ListHeaderComponent={<View style={styles.header}>
        <ScreenHeader title="Messages" detail="Customer and event-team conversations you are authorized to join."/>
        <Text style={{fontSize:12,color:colors.secondary}}>{live?'● Live inbox':'Messages sync automatically when connected'}</Text>
        {totalUnread?<StatusBadge status={`${totalUnread} UNREAD`}/>:null}
        <Text style={[styles.note,{color:colors.secondary}]}>Your inbox only shows authorized conversations. Direct customer contact remains restricted until Keystone confirms the required booking permissions.</Text>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      </View>}
      renderItem={({item})=><Card accessibilityLabel={`Open ${conversationTitle(item)}, ${item.unreadCount||0} unread`} onPress={()=>router.push(`/conversations/${item.id}` as never)}>
        <View style={styles.row}>
          <View style={[styles.icon,{backgroundColor:colors.softPrimary}]}><Ionicons name="chatbubbles-outline" size={22} color={colors.primary}/></View>
          <View style={{flex:1,gap:4}}>
            <Text numberOfLines={1} style={[styles.name,{color:colors.text}]}>{conversationTitle(item)}</Text>
            <Text numberOfLines={1} style={[styles.meta,{color:colors.secondary}]}>{item.type.replaceAll('_',' ')}{item.updatedAt?` · ${new Date(item.updatedAt).toLocaleDateString('en-IN')}`:''}</Text>
            <Text numberOfLines={2} style={[styles.preview,{color:colors.secondary}]}>{item.lastMessage?.body||'No visible messages yet'}</Text>
          </View>
          {item.unreadCount>0?<View style={[styles.unread,{backgroundColor:colors.primary}]}><Text style={{color:colors.onPrimary,fontWeight:'800'}}>{item.unreadCount}</Text></View>:null}
        </View>
      </Card>}
      ListEmptyComponent={<Empty title="No conversations yet" detail="Messages appear here once Keystone authorizes you for an event, booking, or other conversation. A lead invitation does not automatically open unrestricted customer chat."/>}
      ListFooterComponent={hasMore||moreError?<View style={{gap:spacing.sm,paddingTop:spacing.lg}}>
        {moreError?<Text accessibilityRole="alert" style={{color:colors.danger}}>{moreError}</Text>:null}
        <Button title={moreBusy?'Loading more…':'Load older conversations'} tone="outline" onPress={()=>void loadMore()} disabled={moreBusy}/>
      </View>:undefined}
    />
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},list:{padding:spacing.lg,paddingBottom:spacing.xxl,flexGrow:1},
  header:{gap:spacing.md,marginBottom:spacing.lg},note:{fontSize:13,lineHeight:20},
  row:{flexDirection:'row',alignItems:'center',gap:spacing.md},
  icon:{width:46,height:46,borderRadius:radius.md,alignItems:'center',justifyContent:'center'},
  name:{fontSize:17,fontWeight:'800'},meta:{fontSize:12},preview:{fontSize:14,lineHeight:20},
  unread:{minWidth:30,height:30,borderRadius:15,alignItems:'center',justifyContent:'center',paddingHorizontal:5},
});
