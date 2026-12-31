import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations } from '@/realtime/conversations';
import { friendlyError } from '@/services/api';
import { chatCache } from '@/services/chat-cache';
import { partnerMessaging, type ChatAction, type PartnerConversation } from '@/services/partner-messaging';
import { applyChatAction, chatActionError, orderChats, rowsAfterPage, withLocalChanges } from '@/services/chat-actions.mjs';
import { ChatActionsSheet } from '@/components/ChatActionsSheet';
import { ConvoRow } from '@/components/ConvoRow';
import { chatTitle, hasConversation, previewText } from '@/services/chat-view.mjs';
import { Banner, Button, Group, Icon, Loadable, LoadError, Screen, Skeleton, StateView, useTokens } from '@/ui';

/**
 * Messages, laid out as in the customer app: search, Keystone Support pinned at the top, the Archived row, then the chats Keystone has
 * authorised this partner to join, newest first, with unread counts. Updates arrive live (and every 30 s as a fallback); older
 * conversations load at the end.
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
  const [error,setError]=useState('');
  const [moreError,setMoreError]=useState('');
  const [reload,setReload]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const cursor=useRef<string|null>(null);
  const activeOwner=useRef(user?.id);activeOwner.current=user?.id;
  const refreshLock=useRef(false),lastRealtimeRefresh=useRef(0);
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
      .finally(()=>{if(!abort.signal.aborted)setBusy(false)});
    return()=>abort.abort();
  },[user?.id,reload]));
  const retry=()=>setReload(x=>x+1);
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
    }));
    const lifecycle=AppState.addEventListener('change',state=>{if(state==='active'){resumeConversations();refreshFromRealtime()}else if(state==='background')pauseConversations()});
    const fallback=setInterval(()=>{if(AppState.currentState==='active')refreshFromRealtime()},30000);
    return()=>{handlers.forEach(remove=>remove());lifecycle.remove();clearInterval(fallback)};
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
  const [query,setQuery]=useState('');
  const me=user?.id;
  // Keystone Support is the partner's one support chat: pinned at the top by itself, never in the list below (as in the customer app).
  const support=useMemo(()=>rows.find(row=>row.type==='CUSTOMER_SUPPORT')??null,[rows]);
  // A customer is listed only once someone has written. Tapping "Message" opens an empty chat on the server; it is still fetched and watched
  // (rows), so it appears here the moment its first message arrives.
  const visible=useMemo(()=>rows.filter(row=>row.type!=='CUSTOMER_SUPPORT'&&hasConversation(row)),[rows]);
  const q=query.trim().toLowerCase();
  const searching=Boolean(q);
  const matches=(item:PartnerConversation)=>[chatTitle(item,me),previewText(item,me)].some(v=>v.toLowerCase().includes(q));
  const shown=useMemo(()=>searching?visible.filter(matches):visible,[visible,q,me]);
  const showSupport=!searching||(support?.lastMessage?matches(support):false)||['keystone support','customer care','support'].some(name=>name.includes(q));
  const navigating=useRef(false);
  useFocusEffect(useCallback(()=>{navigating.current=false},[]));
  const open=(path:string)=>{if(navigating.current)return;navigating.current=true;router.push(path as never)};
  // Before the first time, Keystone Support has no chat yet: the chat screen opens it (once; Keystone returns the same one ever after).
  const openSupport=()=>open(support?`/conversations/${encodeURIComponent(support.id)}`:'/conversations/support');
  // As in WhatsApp, archived chats wait behind one row at the top of the chats.
  const archivedLabel=archivedMore?`${archivedCount}+`:String(archivedCount);
  const loading=busy&&!rows.length;
  const archivedRow=(archivedCount||archivedMore)&&!searching?<Group inset={72} style={{marginTop:showSupport?12:16}}>
    <Pressable onPress={()=>open('/conversations/archived')} accessibilityRole="button" accessibilityLabel={`Archived chats, ${archivedLabel}`}
      style={({pressed})=>[styles.archivedRow,pressed?{backgroundColor:t.press}:null]}>
      <View style={styles.archivedIcon}><Icon name="archive" size={22} color={t.secondary} strokeWidth={1.9}/></View>
      <Text style={[styles.archivedText,{color:t.ink}]}>Archived</Text>
      <Text style={[styles.archivedCount,{color:t.secondary}]}>{archivedLabel}</Text>
    </Pressable>
  </Group>:null;
  return <Screen tabs header={{kind:'root',title:'Messages',right:<NotificationBell filled/>,icon:'chat'}}>
    <View style={[styles.search,{backgroundColor:t.subtle}]}>
      <Icon name="search" size={19} color={t.secondary}/>
      <TextInput value={query} onChangeText={setQuery} accessibilityLabel="Search messages" returnKeyType="search" placeholder="Search" placeholderTextColor={t.secondary}
        autoCorrect={false} style={[styles.searchInput,{color:t.ink}]}/>
      {query?<Pressable onPress={()=>setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}><Icon name="x" size={18} color={t.secondary}/></Pressable>:null}
    </View>
    {error&&visible.length?<View style={{marginTop:16}}><Banner tone="bad" icon={null} action={<Button label="Try again" variant="secondary" size="sm" onPress={retry}/>}>{error}</Banner></View>:null}
    {actionError?<View style={{marginTop:16}}><Banner tone="bad" icon={null} action={<Button label="OK" variant="ghost" size="sm" onPress={()=>setActionError('')}/>}>{actionError}</Banner></View>:null}
    {showSupport?<>
      <View style={styles.pinned}><Icon name="bookmark" size={14} color={t.secondary}/><Text style={[styles.pinnedText,{color:t.secondary}]}>Pinned</Text></View>
      <Group inset={72}>
        <ConvoRow support name="Keystone Support" item={support} fallback={support?.lastMessage?undefined:'Message the Keystone support team.'} me={me} onPress={openSupport}/>
      </Group>
    </>:null}
    {/* The chats wait behind the skeleton gate (no flash of placeholders on a fast load); nothing loaded and a failure: the shared page
        that says why, and comes back by itself when the phone is online again. */}
    <Loadable loading={loading} skeleton={<View accessibilityLabel="Loading conversations" accessibilityRole="progressbar" style={{marginTop:12}}><Group inset={72}>{[0,1,2].map(i=><View key={i} style={styles.row}><Skeleton width={46} height={46} radius={23}/><View style={{flex:1,gap:8}}><Skeleton width="55%" height={14}/><Skeleton width="82%" height={12}/></View></View>)}</Group></View>}>{()=><>
      {archivedRow}
      {error&&!visible.length?<LoadError title="Messages didn’t load" error={error} onRetry={retry}/>
        :shown.length?<Group inset={72} style={{marginTop:archivedRow?8:showSupport?12:16}}>
          {shown.map(item=><ConvoRow key={item.id} name={chatTitle(item,me)} item={item} me={me} onPress={()=>open(`/conversations/${encodeURIComponent(item.id)}`)} onLongPress={()=>setMenuFor(item)}/>)}
        </Group>
        :searching&&!showSupport?<StateView icon="search" title="No matching conversations" body="Try another name or word."/>
        :!searching?<Text style={[styles.note,{color:t.tertiary}]}>Customer chats show once someone writes</Text>:null}
      {hasMore||moreError?<View style={{gap:10,marginTop:12}}>
        {moreError?<Banner tone="bad" icon={null}>{moreError}</Banner>:null}
        <Button label={moreBusy?'Loading…':'Load earlier conversations'} variant="secondary" busy={moreBusy} onPress={()=>void loadMore()}/>
      </View>:null}
    </>}</Loadable>
    {menuFor?<ChatActionsSheet item={menuFor} name={chatTitle(menuFor,me)} onClosed={()=>setMenuFor(null)} onAction={key=>void act(menuFor,key)}/>:null}
  </Screen>;
}

const styles=StyleSheet.create({
  search:{flexDirection:'row',alignItems:'center',gap:9,minHeight:44,paddingHorizontal:12,borderRadius:12},
  searchInput:{flex:1,minWidth:0,fontSize:18,minHeight:44,outlineStyle:'none'} as object,
  pinned:{flexDirection:'row',alignItems:'center',gap:5,marginTop:16,marginHorizontal:4,marginBottom:8},
  pinnedText:{fontSize:12,lineHeight:16.5},
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:11,paddingHorizontal:14},
  archivedRow:{flexDirection:'row',alignItems:'center',gap:12,minHeight:56,paddingVertical:8,paddingHorizontal:14},
  archivedIcon:{width:46,alignItems:'center'},
  archivedText:{flex:1,fontSize:16,lineHeight:22,fontWeight:'600'},
  archivedCount:{fontSize:14,lineHeight:19},
  note:{fontSize:14,lineHeight:19,textAlign:'center',marginTop:20},
});
