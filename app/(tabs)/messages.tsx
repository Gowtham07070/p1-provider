import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations } from '@/realtime/conversations';
import { friendlyError } from '@/services/api';
import { chatCache } from '@/services/chat-cache';
import { partnerMessaging, type ChatAction, type PartnerConversation } from '@/services/partner-messaging';
import { applyChatAction, chatActionError, orderChats, rowsAfterPage, withLocalChanges } from '@/services/chat-actions.mjs';
import { ChatActionsSheet } from '@/components/ChatActionsSheet';
import { chatTitle, hasConversation, previewText } from '@/services/chat-view.mjs';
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
  // Chat actions (long press): the chat whose options are open, how many chats are archived, and what did not go through.
  const [menuFor,setMenuFor]=useState<PartnerConversation|null>(null);
  const [archivedCount,setArchivedCount]=useState(0),[archivedMore,setArchivedMore]=useState(false);
  const [actionError,setActionError]=useState('');
  /** The actions taken here, by chat, so a reload that set off before one cannot undo it on screen (see withLocalChanges). */
  const localChanges=useRef(new Map<string,{key:ChatAction;at:number;when?:number}>());
  /** A reload's rows as they should show: the actions taken since it set off applied again, pinned chats first. */
  /**
   * Actions taken inside a chat (its ⋮ menu), handed over by the chat cache, count as this screen's own: every read that set off before one
   * applies it again. Unarchiving is left to the next read (it brings a chat back here, never takes one away).
   */
  const takeNoted=(owner:string)=>{
    const noted=chatCache.takeActions(owner).filter(note=>note.key!=='unarchive');
    for(const note of noted)localChanges.current.set(note.id,{key:note.key,at:note.at,when:note.at});
    return noted;
  };
  const shape=(fetched:PartnerConversation[],startedAt:number)=>{if(activeOwner.current)takeNoted(activeOwner.current);return orderChats(withLocalChanges(fetched,localChanges.current,startedAt))};
  // Every list read (and archived count) is numbered; a response is shown only if no later-numbered one has been shown already (a failed later read does not hold
  // back an earlier good one, and a slow earlier one cannot overwrite a later one).
  const listSeq=useRef(0),appliedSeq=useRef(0),archivedSeq=useRef(0),archivedApplied=useRef(0);
  /** How many archived chats wait behind the Archived row; "30+" only when there is a further page. */
  const countArchived=(owner:string,signal?:AbortSignal)=>{
    const seq=++archivedSeq.current;
    void partnerMessaging.archived(undefined,signal).then(found=>{
      if(signal?.aborted||seq<=archivedApplied.current||activeOwner.current!==owner)return;
      archivedApplied.current=seq;
      setArchivedCount(found.filter(hasConversation).length);setArchivedMore(found.length===30&&!!found.at(-1)?.cursor);
    }).catch(()=>undefined);
  };
  useFocusEffect(useCallback(()=>{
    const abort=new AbortController(),owner=user?.id;
    const startedAt=Date.now(),seq=++listSeq.current;
    setBusy(true);setError('');setMoreError('');setMoreBusy(false);cursor.current=null;setHasMore(false);
    if(!owner){setRows([]);setBusy(false);return()=>abort.abort()}
    // Actions taken inside a chat (its ⋮ menu) show at once, before this read answers.
    const noted=takeNoted(owner);
    if(noted.length)setRows(current=>orderChats(noted.reduce((rows,note)=>applyChatAction(rows,note.id,note.key,new Date(note.at)).map(row=>row.id===note.id&&note.key==='unblock'?{...row,blocked:note.blocked}:row),current)));
    countArchived(owner,abort.signal);
    void partnerMessaging.list(undefined,abort.signal).then(result=>{
      if(abort.signal.aborted||activeOwner.current!==owner||seq<=appliedSeq.current)return;
      appliedSeq.current=seq;
      setRows(shape(result,startedAt));cursor.current=result.at(-1)?.cursor||null;setHasMore(result.length===30&&!!cursor.current);
    }).catch(cause=>{if(!abort.signal.aborted&&activeOwner.current===owner&&seq>appliedSeq.current)setError(friendlyError(cause))})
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
      const startedAt=Date.now(),seq=++listSeq.current;
      // A new message unarchives a chat on the server, so the Archived row is counted again too.
      countArchived(owner);
      void partnerMessaging.list().then(next=>{
        if(activeOwner.current===owner&&seq>appliedSeq.current){
          appliedSeq.current=seq;
          // Older pages already loaded stay (by place in the list), so a live update does not shrink the list under the partner's finger.
          setRows(prev=>orderChats([...shape(next,startedAt),...rowsAfterPage(prev,next)]));
          if(!cursor.current){cursor.current=next.at(-1)?.cursor||null;setHasMore(next.length===30&&!!cursor.current)}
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
    const startedAt=Date.now();
    try{
      const data=await partnerMessaging.list(next);
      if(activeOwner.current!==owner)return;
      setRows(prev=>{
        const ids=new Set(prev.map(row=>row.id));
        return [...prev,...withLocalChanges(data,localChanges.current,startedAt).filter(row=>!ids.has(row.id))];
      });
      cursor.current=data.at(-1)?.cursor||null;setHasMore(data.length===30&&!!cursor.current);
    }catch(cause){if(activeOwner.current===owner)setMoreError(friendlyError(cause))}
    finally{setMoreBusy(false)}
  };
  /**
   * Page one read again after an action, quietly: no loading state, and the older chats already loaded stay below it. The archived count
   * is read again with it.
   */
  const refreshQuietly=(owner:string)=>{
    const startedAt=Date.now(),seq=++listSeq.current;
    countArchived(owner);
    void partnerMessaging.list().then(next=>{
      if(seq<=appliedSeq.current||activeOwner.current!==owner)return;
      appliedSeq.current=seq;
      // The older pages already loaded stay, from where the fresh first page ends (by position in the list, not by index).
      setRows(prev=>orderChats([...shape(next,startedAt),...rowsAfterPage(prev,next)]));
      // A focus load this read overtook had started the paging again.
      if(!cursor.current){cursor.current=next.at(-1)?.cursor||null;setHasMore(next.length===30&&!!cursor.current)}
    }).catch(()=>undefined);
  };
  /**
   * A chat action from the long-press sheet. The list changes at once; if Keystone refuses, the chat is put back as it was and the reason
   * is shown. The list is then read again.
   */
  const act=async(item:PartnerConversation,key:ChatAction)=>{
    const owner=user?.id;
    if(!owner)return;
    setActionError('');
    // Until Keystone answers, every reload shows the action (at: Infinity). `when` is the tap, so re-applied pins keep their order.
    const when=Date.now(),pending={key,at:Number.POSITIVE_INFINITY,when};
    localChanges.current.set(item.id,pending);
    setRows(current=>orderChats(applyChatAction(current,item.id,key,new Date(when))));
    // A deleted chat's messages leave the cache too, or they would show again the next time it opens.
    if(key==='delete')chatCache.forget(owner,item.id);
    try{
      const result=await partnerMessaging.act(item.id,key);
      // Done: from now on only reloads that set off before this still need it applied again (unless a later action on it is under way).
      const mine=localChanges.current.get(item.id)===pending;
      if(activeOwner.current!==owner){if(mine)localChanges.current.delete(item.id);return}
      if(mine)localChanges.current.set(item.id,{key,at:Date.now(),when});
      // Again, in case a read-ahead under way at the tap put it back.
      if(key==='delete')chatCache.forget(owner,item.id);
      if(key==='archive')setArchivedCount(count=>count+1);
      if(key==='unblock'&&result.blocked)setRows(current=>current.map(row=>row.id===item.id?{...row,blocked:result.blocked}:row));
    }catch(cause){
      if(localChanges.current.get(item.id)===pending)localChanges.current.delete(item.id);
      if(activeOwner.current!==owner)return;
      setRows(current=>orderChats([...current.filter(row=>row.id!==item.id),item]));
      setActionError(chatActionError(cause));
    }
    refreshQuietly(owner);
  };
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState<ChatFilter>('ALL');
  const me=user?.id;
  // A customer is listed only once someone has written. Tapping "Message" opens an empty chat on the server; it is still fetched and watched
  // (rows), so it appears here the moment its first message arrives.
  const visible=useMemo(()=>rows.filter(hasConversation),[rows]);
  // With the last chat archived or deleted, the search box and chips go with it: start again from all chats, so nothing stays hidden.
  useEffect(()=>{if(!visible.length){setFilter('ALL');setSearch('')}},[visible.length]);
  // As in WhatsApp, archived chats wait behind one row at the top of the chats (shown also when every other chat is archived).
  const archivedLabel=archivedMore?'30+':archivedCount;
  const archivedRow=((archivedCount||archivedMore)&&(!visible.length||filter==='ALL'&&!search.trim())?<View style={{marginTop:10}}><Group inset={78}>
          <Pressable onPress={()=>router.push('/conversations/archived' as never)} accessibilityRole="button" accessibilityLabel={`Archived chats, ${archivedLabel}`}>
            {({pressed})=><View style={[styles.row,pressed&&{backgroundColor:t.press}]}>
              <View style={styles.archivedIcon}><Icon name="archive" size={22} color={t.secondary} strokeWidth={1.9}/></View>
              <Text style={[type.bodyStrong,styles.title,{color:t.ink}]}>Archived</Text>
              <Text style={[type.sub,{color:t.secondary}]}>{archivedLabel}</Text>
            </View>}
          </Pressable>
        </Group></View>:null);
  const totalUnread=useMemo(()=>rows.reduce((sum,item)=>sum+Math.max(item.unreadCount||0,0),0),[rows]);
  const counts=useMemo(()=>({ALL:visible.length,UNREAD:visible.filter(r=>(r.unreadCount||0)>0).length,CUSTOMER:visible.filter(r=>chatGroup(r.type)==='CUSTOMER').length,BOOKING:visible.filter(r=>chatGroup(r.type)==='BOOKING').length,
    EVENT:visible.filter(r=>chatGroup(r.type)==='EVENT').length,SUPPORT:visible.filter(r=>chatGroup(r.type)==='SUPPORT').length}),[visible]);
  const shown=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return visible.filter(r=>(filter==='ALL'||(filter==='UNREAD'?(r.unreadCount||0)>0:chatGroup(r.type)===filter))
      &&(!q||[chatTitle(r,me),previewText(r,me),conversationKind(r.type)].some(v=>v.toLowerCase().includes(q))));
  },[visible,filter,search,me]);
  return <Screen tabs header={{kind:'root',title:'Messages',sub:!visible.length?'Customers and event teams':totalUnread?`${totalUnread} unread ${totalUnread===1?'message':'messages'}`:live?'All caught up':'Customers and event teams',right:<NotificationBell filled/>,icon:'chat'}}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.link} colors={[t.link]}/>}>
    {visible.length?<>
      <Field label="Search chats" hideLabel leadingIcon="search" value={search} onChangeText={setSearch} placeholder="Search chats"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing"/>
      <View style={{marginTop:10,marginBottom:4}}>
        <ChipRow>{CHAT_FILTERS.filter(([value])=>value==='ALL'||value==='UNREAD'||counts[value]>0).map(([value,label])=>
          <Chip key={value} label={label} count={value==='ALL'?undefined:counts[value]} selected={filter===value} onPress={()=>setFilter(value)}/>)}</ChipRow>
      </View>
    </>:null}
    <Loadable loading={busy&&!rows.length} skeleton={<View style={{gap:12,marginTop:8}}><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/><Skeleton height={72} radius={14}/></View>}>{()=>(
      error&&!visible.length?<LoadError title="Messages didn’t load" error={error} onRetry={refresh} />
      :!visible.length?<>{archivedRow}<StateView icon="chat" title="No conversations yet"
          body="A chat appears here once a message is sent in it, by you, a customer or the Keystone team. A lead invitation alone does not open a chat with the customer."/></>
      :<>
        {error?<View style={{marginBottom:12}}><Banner tone="warn" icon="alert">{error}</Banner></View>:null}
        {actionError?<View style={{marginBottom:12}}><Banner tone="bad" icon="alert">{actionError}</Banner></View>:null}
        {archivedRow}
        {shown.length?<View style={{marginTop:10}}><Group inset={78}>
          {shown.map(item=>{
            const title=chatTitle(item,me);
            const preview=previewText(item,me);
            const unread=Math.max(item.unreadCount||0,0);
            const when=item.updatedAt?conversationTime(item.updatedAt):'';
            const icon=chatGroup(item.type)==='EVENT'?'users':chatGroup(item.type)==='SUPPORT'?'lifebuoy':null;
            return <Pressable key={item.id} onPress={()=>router.push(`/conversations/${encodeURIComponent(item.id)}` as never)} accessibilityRole="button"
              onLongPress={()=>setMenuFor(item)} delayLongPress={350} accessibilityHint="Long press for pin, archive, block and delete"
              accessibilityActions={[{name:'longpress',label:'Chat options'}]} onAccessibilityAction={event=>{if(event.nativeEvent.actionName==='longpress')setMenuFor(item)}}
              accessibilityLabel={`${title}, ${conversationKind(item.type)}, ${item.pinned?'pinned, ':''}${unread?`${unread} unread, `:''}${preview}, ${when}`}>
              {({pressed})=><View style={[styles.row,pressed&&{backgroundColor:t.press}]}>
                <Avatar label={title} icon={icon} seed={item.id} size={52}/>
                <View style={styles.body}>
                  <View style={styles.top}>
                    <Text numberOfLines={1} style={[type.bodyStrong,styles.title,{color:t.ink}]}>{title}</Text>
                    <Text style={[styles.when,{color:unread?t.link:t.tertiary,fontWeight:unread?'700':'400'}]}>{when}</Text>
                  </View>
                  <View style={styles.top}>
                    <Text numberOfLines={1} style={[type.sub,styles.title,{color:unread?t.ink:t.secondary,fontWeight:unread?'600':'400'}]}>{preview}</Text>
                    {item.pinned?<Icon name="tack" size={15} color={t.tertiary} strokeWidth={2}/>:null}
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
    {menuFor?<ChatActionsSheet item={menuFor} name={chatTitle(menuFor,me)} onClosed={()=>setMenuFor(null)} onAction={key=>void act(menuFor,key)}/>:null}
    <View style={styles.footRow}>
      <Icon name="lock" size={14} color={t.tertiary}/>
      <Text style={[type.foot,{color:t.secondary,flex:1}]}>Only people in a chat can read it. Phone numbers and links open up once Keystone confirms the booking.</Text>
    </View>
  </Screen>;
}

type ChatFilter='ALL'|'UNREAD'|'CUSTOMER'|'BOOKING'|'EVENT'|'SUPPORT';
const CHAT_FILTERS:readonly [ChatFilter,string][]=[['ALL','All'],['UNREAD','Unread'],['CUSTOMER','Customers'],['BOOKING','Bookings'],['EVENT','Events'],['SUPPORT','Support']];
/** Which filter a chat falls under. */
function chatGroup(type?:string|null):Exclude<ChatFilter,'ALL'|'UNREAD'>|'OTHER'{
  const kind=String(type??'').toUpperCase();
  if(kind==='BOOKING_DIRECT')return 'BOOKING';
  // A customer's chat outside any booking (they or you wrote first, before or after a booking).
  if(kind==='DIRECT')return 'CUSTOMER';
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
  archivedIcon:{width:52,alignItems:'center'},
});
