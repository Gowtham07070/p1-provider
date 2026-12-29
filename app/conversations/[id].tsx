import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { keyboardBehavior, setKeyboardBackdrop, useKeyboardVisible } from '@/ui/keyboard';
import { Loading } from '@/components/common/UI';
import { useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations, sendTyping } from '@/realtime/conversations';
import type { LiveMessage } from '@/realtime/conversation-manager';
import { friendlyError } from '@/services/api';
import { bubbleTime, chatRows, chatTitle, deliveryMark, hueIndex, otherNames, type ChatRow } from '@/services/chat-view.mjs';
import { chatCache, mergeMessages } from '@/services/chat-cache';
import { partnerMessaging, type PartnerConversationDetails, type PartnerMessage } from '@/services/partner-messaging';
import { blockFromError, blockedNotice, chatActionError } from '@/services/chat-actions.mjs';
import { isUUID, safeMessageBody } from '@/services/provider-readiness.mjs';
import { conversationKind } from '@/services/tab-view.mjs';
import { ChatWallpaper, chatWallpaperColors } from '@/ui/ChatWallpaper';
import { Avatar, Icon, LoadError, Screen, type, useTokens, type IconName } from '@/ui';

// This UUID is a stable retry identifier, not an authentication secret.
const newClientId=()=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
  const n=Math.floor(Math.random()*16);
  return (c==='x'?n:n&3|8).toString(16);
});

export default function ConversationDetails(){
  const {id}=useLocalSearchParams<{id?:string}>();
  const t=useTokens(),{scheme}=useTheme(),{user}=useAuth();
  // Opens drawn from the cache, like WhatsApp: the chat as last seen (or its row in the chat list, for the header), refreshed behind.
  const cached=useMemo(()=>chatCache.thread(user?.id,id),[user?.id,id]);
  const summary=useMemo(()=>chatCache.summary(user?.id,id),[user?.id,id]);
  const [conversation,setConversation]=useState<PartnerConversationDetails|undefined>(()=>cached?.details);
  const [items,setItems]=useState<PartnerMessage[]>(()=>cached?.messages??[]);
  const [nextCursor,setNextCursor]=useState<string|null>(()=>cached?.nextCursor??null);
  const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
  const [loadingMore,setLoadingMore]=useState(false),[sending,setSending]=useState(false);
  const [draft,setDraft]=useState(''),[error,setError]=useState(''),[sendError,setSendError]=useState('');
  const [moreError,setMoreError]=useState(''),[notice,setNotice]=useState('');
  const [reload,setReload]=useState(0);
  const [live,setLive]=useState<'online'|'offline'|'connecting'>('connecting');
  const [typing,setTyping]=useState(false);
  const [otherReadSeq,setOtherReadSeq]=useState(0);
  const lastSeq=useRef(Math.max(0,...(cached?.messages??[]).map(m=>Number(m.seq)||0)));
  const typingStop=useRef<ReturnType<typeof setTimeout>|null>(null);
  const lastTypingStart=useRef(0);
  const remoteTypingStop=useRef<ReturnType<typeof setTimeout>|null>(null);
  const sendLock=useRef(false),draftKey=useRef<{body:string;id:string}|null>(null);
  const accountRef=useRef(user?.id);
  accountRef.current=user?.id;
  // The messages on screen, for a load to tell what it found already there from what came in while it ran.
  const itemsRef=useRef(items);
  itemsRef.current=items;
  // Another chat or account in this same screen starts from that chat's cache (the first render already did).
  const shownFor=useRef(`${id}|${user?.id}`);
  useEffect(()=>{
    const key=`${id}|${user?.id}`;
    if(shownFor.current===key)return;
    shownFor.current=key;
    const next=chatCache.thread(user?.id,id);
    setConversation(next?.details);setItems(next?.messages??[]);setNextCursor(next?.nextCursor??null);
    setDraft('');setError('');setSendError('');setNotice('');setTyping(false);setOtherReadSeq(0);
    lastSeq.current=Math.max(0,...(next?.messages??[]).map(m=>Number(m.seq)||0));draftKey.current=null;setLive('connecting');
  },[id,user?.id]);
  // Whatever this chat shows is kept for the next time it opens.
  useEffect(()=>{
    if(user?.id&&id&&conversation)chatCache.setThread(user.id,id,{details:conversation,messages:items,nextCursor});
  },[user?.id,id,conversation,items,nextCursor]);


  useFocusEffect(useCallback(()=>{
    const ctrl=new AbortController(),owner=user?.id;
    setError('');setLoading(true);
    if(!owner||!isUUID(id)){setLoading(false);setError('Invalid conversation or account reference.');return()=>ctrl.abort()}
    // What was on screen when this load set off: anything else came in while it ran (sent, held for checking, or delivered live).
    const known=new Set(itemsRef.current.map(m=>m.id));
    void Promise.all([partnerMessaging.get(id,ctrl.signal),partnerMessaging.messages(id,undefined,ctrl.signal)])
      .then(([details,page])=>{
        if(ctrl.signal.aborted||accountRef.current!==owner)return;
        setConversation(details);
        lastSeq.current=Math.max(lastSeq.current,...page.messages.map(m=>Number(m.seq)||0));
        // A last page means nothing older is visible (after the partner deleted the chat, only what came later is): cached messages that
        // are not on it go, and only the page and what came in while this load ran stay.
        const inPage=new Set(page.messages.map(m=>m.id));
        const keep=(m:PartnerMessage)=>inPage.has(m.id)||!known.has(m.id);
        // Deleted here or on another device: whatever the phone kept from before then goes, however many messages came after it.
        const cleared=Date.parse(details.clearedAt??'')||0;
        const visible=(m:PartnerMessage)=>!cleared||inPage.has(m.id)||Date.parse(m.createdAt)>cleared;
        const dropped=itemsRef.current.some(m=>!visible(m));
        setItems(old=>mergeMessages(old.filter(m=>visible(m)&&(page.nextCursor!==null||keep(m))),page.messages));
        // Keep a deeper cursor already reached (earlier messages loaded before); otherwise start from this page's.
        setNextCursor(current=>!dropped&&current&&page.nextCursor&&itemsRef.current.length>page.messages.length?current:page.nextCursor);
        if(details.access==='participant'&&page.messages.length)void partnerMessaging.markRead(id).catch(()=>undefined);
      })
      .catch(cause=>{if(!ctrl.signal.aborted&&accountRef.current===owner)setError(friendlyError(cause))})
      .finally(()=>{if(!ctrl.signal.aborted){setLoading(false);setRefreshing(false)}});
    return()=>ctrl.abort();
  },[id,user?.id,reload]));
  const refresh=()=>{setRefreshing(true);setReload(v=>v+1)};
  useFocusEffect(useCallback(()=>{
    if(!user?.id||!isUUID(id)||!conversation?.access)return;
    const owner=user.id;
    const reconcile=()=>{
      // A block lifted (or set) on the other side sends no event, so the details are read again too, for the blocked bar only.
      void partnerMessaging.get(id).then(details=>{
        if(accountRef.current===owner)setConversation(current=>current&&(current.blocked??null)!==(details.blocked??null)?{...current,blocked:details.blocked??null}:current);
      }).catch(()=>undefined);
      void partnerMessaging.messages(id).then(page=>{
        if(accountRef.current!==owner)return;
        lastSeq.current=Math.max(lastSeq.current,...page.messages.map(row=>Number(row.seq)||0));
        setItems(old=>{
          const unique=new Map(old.map(row=>[row.id,row]));
          for(const row of page.messages)unique.set(row.id,{...unique.get(row.id),...row});
          return [...unique.values()].sort((a,b)=>Number(b.seq||0)-Number(a.seq||0)||
            Date.parse(b.createdAt)-Date.parse(a.createdAt));
        });
        if(conversation.access==='participant')void partnerMessaging.markRead(id).catch(()=>undefined);
      }).catch(()=>undefined);
    };
    const incoming=(item:LiveMessage)=>{
      if(item.conversationId!==id||accountRef.current!==owner)return;
      lastSeq.current=Math.max(lastSeq.current,Number(item.seq)||0);
      setItems(old=>{
        const row=item as unknown as PartnerMessage;
        const prev=old.find(m=>m.id===item.id);
        return [{...prev,...row},...old.filter(m=>m.id!==item.id)];
      });
      if(item.senderId!==owner&&conversation.access==='participant')
        void partnerMessaging.markRead(id).catch(()=>undefined);
    };
    const patch=(item:LiveMessage)=>{
      if(item.conversationId!==id||accountRef.current!==owner)return;
      setItems(old=>old.map(row=>row.id===item.id?{...row,...item as unknown as PartnerMessage}:row));
    };
    const stop=watchConversation(owner,id,{
      onMessage:incoming,onSystem:incoming,onEdited:patch,onWithdrawn:patch,onModerated:patch,
      onStatus:setLive,onReconcile:reconcile,getLastSeq:()=>lastSeq.current,
      onRead:item=>{if(item.userId!==owner)setOtherReadSeq(v=>Math.max(v,item.lastReadSeq))},
      onTyping:item=>{
        if(item.userId===owner)return;
        if(remoteTypingStop.current)clearTimeout(remoteTypingStop.current);
        setTyping(item.state==='start');
        if(item.state==='start')remoteTypingStop.current=setTimeout(()=>setTyping(false),4500);
      },
      onAccessRevoked:()=>{setItems([]);setConversation(undefined);setError('Conversation access was revoked. Return to Messages to refresh your permissions.')},
      onError:message=>setError(message),
    },conversation.access);
    const lifecycle=AppState.addEventListener('change',state=>{if(state==='active'){resumeConversations();reconcile()}else if(state==='background')pauseConversations()});
    const fallback=setInterval(()=>{if(AppState.currentState==='active')reconcile()},25000);
    return()=>{
      stop();lifecycle.remove();clearInterval(fallback);
      sendTyping(id,false);
      if(typingStop.current)clearTimeout(typingStop.current);
      if(remoteTypingStop.current)clearTimeout(remoteTypingStop.current);
    };
  },[user?.id,id,conversation?.access]));

  const loadMore=async()=>{
    if(!id||!nextCursor||loadingMore)return;
    setLoadingMore(true);setMoreError('');
    try{
      const page=await partnerMessaging.messages(id,nextCursor);
      setItems(prev=>{const ids=new Set(prev.map(m=>m.id));return [...prev,...page.messages.filter(m=>!ids.has(m.id))]});
      setNextCursor(page.nextCursor);
    }catch(cause){setMoreError(friendlyError(cause))}finally{setLoadingMore(false)}
  };
  const change=(value:string)=>{
    setDraft(value);setSendError('');setNotice('');
    if(draftKey.current?.body!==value.trim())draftKey.current=null;
    if(!id||conversation?.access!=='participant')return;
    if(typingStop.current)clearTimeout(typingStop.current);
    if(!value.trim()){sendTyping(id,false);lastTypingStart.current=0}
    else if(Date.now()-lastTypingStart.current>2500){sendTyping(id,true);lastTypingStart.current=Date.now()}
    if(value.trim())typingStop.current=setTimeout(()=>{sendTyping(id,false);lastTypingStart.current=0},1700);
  };
  const send=async()=>{
    if(sendLock.current||!id||conversation?.access!=='participant')return;
    let body:string;
    try{body=safeMessageBody(draft)}catch(cause){setSendError(cause instanceof Error?cause.message:'Enter a message.');return}
    if(!draftKey.current||draftKey.current.body!==body)draftKey.current={body,id:newClientId()};
    const key=draftKey.current.id;
    sendLock.current=true;setSending(true);setSendError('');setNotice('');
    // As in WhatsApp, the box empties the moment Send is tapped and keeps the keyboard up, ready for the next message.
    setDraft('');sendTyping(id,false);
    try{
      const confirmed=await partnerMessaging.send(id,body,key);
      setItems(previous=>[confirmed,...previous.filter(item=>item.id!==confirmed.id)]);
      // The ticks on the bubble show delivery; only a message held for checking gets a word under the box.
      setNotice(confirmed.deliveryStatus==='PENDING'?'Keystone is checking your message before it’s delivered.':'');
      if(draftKey.current?.id===key)draftKey.current=null;
    }catch(cause){
      // Not sent: the text comes back (unless something new is being typed), and Send again reuses the same message id, so a
      // message that did reach Keystone is never posted twice.
      setDraft(current=>current||body);
      // Refused because the chat is blocked: the reason replaces the message box.
      const block=blockFromError(cause);
      if(block){setConversation(current=>current?{...current,blocked:block}:current);return}
      setSendError(friendlyError(cause));
    }
    finally{sendLock.current=false;setSending(false)}
  };
  const rows=useMemo(()=>chatRows(items),[items]);
  const insets=useSafeAreaInsets();
  const keyboardOpen=useKeyboardVisible();
  const ground=chatWallpaperColors(scheme).ground;
  // While this chat is open, the moment the keyboard opens or closes shows the chat's own colour, never a white band.
  useFocusEffect(useCallback(()=>{setKeyboardBackdrop(ground);return()=>setKeyboardBackdrop(null)},[ground]));
  const listRef=useRef<FlatList<ChatRow<PartnerMessage>>>(null);
  const [awayFromBottom,setAwayFromBottom]=useState(false);
  const [unblocking,setUnblocking]=useState(false);
  const onScroll=(e:NativeSyntheticEvent<NativeScrollEvent>)=>{const away=e.nativeEvent.contentOffset.y>320;if(away!==awayFromBottom)setAwayFromBottom(away)};

  // A full placeholder only when nothing is known about this chat yet (opened from a link, not from the list).
  if(loading&&!conversation&&!summary)return <Loading variant="chat" label="Loading conversation…"/>;
  if(error&&!conversation)return <Screen header={{kind:'back',backLabel:'Messages'}}><LoadError title="This chat didn’t load" error={error} onRetry={refresh}/></Screen>;

  const known=conversation??summary;
  const title=chatTitle(known,user?.id);
  const group=otherNames(known,user?.id).length>1;
  const mineBg=scheme==='dark'?'#11504F':'#CDF2E6';
  const theirsBg=scheme==='dark'?'#202426':'#FFFFFF';
  const noteBg=scheme==='dark'?'#2B2717':'#FFF3C9';
  const noteInk=scheme==='dark'?'#E9DDA8':'#5C4A0E';
  const status=typing?'typing…':live==='online'?conversationKind(known?.type):live==='connecting'?'Connecting…':'Offline · reconnecting';
  const avatarIcon:IconName|null=known?.type==='EVENT_COORDINATION'||known?.type==='SHARED_EVENT'?'users':known?.type==='CUSTOMER_SUPPORT'||known?.type==='CUSTOMER_ADMIN'?'lifebuoy':null;
  // Until the chat's details arrive the box is shown (so nothing jumps), but sending waits for them.
  const canWrite=conversation?conversation.access==='participant':true;
  // A booking chat blocked either way round shows why, and what to do, in place of the message box.
  const blockNote=blockedNotice(conversation?.blocked,title);
  const resolveBlock=async()=>{
    if(!blockNote||!id)return;
    if(blockNote.action==='booking'){if(conversation?.bookingId)router.push(`/bookings/${encodeURIComponent(conversation.bookingId)}` as never);return}
    setUnblocking(true);setSendError('');
    try{const result=await partnerMessaging.act(id,'unblock');setConversation(current=>current?{...current,blocked:result.blocked??null}:current)}
    catch(cause){setSendError(chatActionError(cause))}
    finally{setUnblocking(false)}
  };
  const empty=!draft.trim()||!conversation;

  const renderRow=({item}:{item:ChatRow<PartnerMessage>})=>{
    if(item.kind==='day')return <View style={styles.center}><View style={[styles.dayChip,{backgroundColor:theirsBg}]}><Text style={[styles.dayText,{color:t.secondary}]}>{item.label}</Text></View></View>;
    const row=item.message;
    if(item.kind==='system')return <View style={styles.center}><View style={[styles.note,{backgroundColor:noteBg}]}><Text style={[styles.noteText,{color:noteInk}]}>{row.body||'Conversation update'}</Text></View></View>;
    const mine=row.senderId===user?.id;
    const removed=Boolean(row.withdrawnAt||row.moderationHiddenAt||row.body==null);
    const mark=deliveryMark(row,user?.id,otherReadSeq);
    const sender=row.sender?.name||'Event team';
    return <View style={[styles.line,mine?styles.lineMine:styles.lineTheirs,{marginTop:item.first?8:2}]}>
      <View style={[styles.bubble,{backgroundColor:mine?mineBg:theirsBg},
        item.first&&(mine?{borderTopRightRadius:0}:{borderTopLeftRadius:0})]}
        accessible accessibilityLabel={`${mine?'You':sender}: ${removed?'message removed':row.body}. ${bubbleTime(row.createdAt)}${mark==='read'?', read':mark==='pending'?', waiting':''}`}>
        {/* WhatsApp's tail: the first bubble of a group points at its sender from the top corner. */}
        {item.first?<Svg width={8} height={13} style={mine?styles.tailMine:styles.tailTheirs}>
          <Path d={mine?'M0 0H8C6.4 1.6 2.2 6.6 0 12.5Z':'M8 0H0C1.6 1.6 5.8 6.6 8 12.5Z'} fill={mine?mineBg:theirsBg}/>
        </Svg>:null}
        {item.first&&!mine&&group?<Text style={[styles.sender,{color:SENDER_COLORS[hueIndex(row.senderId)]}]}>{sender}</Text>:null}
        {/* The time sits in the bubble's bottom-right corner. An invisible spacer at the end of the text keeps room for it, so a short
            message shares its line with the time and a long one pushes the time onto a line of its own, as in WhatsApp. */}
        <Text selectable={!removed} style={[styles.body,removed&&styles.removed,{color:removed?t.secondary:t.ink}]}>
          {removed?'This message was removed':row.body}
          <Text style={styles.spacer}>{mine?SPACER_MINE:SPACER_THEIRS}</Text>
        </Text>
        <View style={styles.meta}>
            <Text style={[styles.time,{color:t.secondary}]}>{bubbleTime(row.createdAt)}</Text>
            {mark==='pending'?<Icon name="clock" size={13} color={t.secondary} strokeWidth={2}/>
              :mark?<Icon name="checks" size={15} color={mark==='read'?(scheme==='dark'?'#53BDEB':'#1E88C9'):t.secondary} strokeWidth={2}/>:null}
        </View>
      </View>
    </View>;
  };

  // Drawn bottom-up, so the "top" of the list (older messages, the privacy note) is its footer.
  const top=<View style={{paddingTop:12,gap:8}}>
    {loading&&!items.length?<View style={styles.center}><View style={[styles.dayChip,{backgroundColor:theirsBg}]}><Text style={[styles.dayText,{color:t.secondary}]}>Loading messages…</Text></View></View>:null}
    {/* One notice, as in WhatsApp: the privacy note only when Keystone's own opening notice is not already in the chat. */}
    {conversation?.contactSharing==='RESTRICTED'&&!rows.some(row=>row.kind==='system')?<View style={styles.center}><View style={[styles.note,{backgroundColor:noteBg}]}>
      <Icon name="lock" size={13} color={noteInk} strokeWidth={2}/>
      <Text style={[styles.noteText,{color:noteInk,flexShrink:1}]}>Phone numbers and links stay hidden until the booking is confirmed.</Text>
    </View></View>:null}
    {nextCursor?<View style={styles.center}>
      <Pressable onPress={()=>void loadMore()} disabled={loadingMore} accessibilityRole="button" style={[styles.dayChip,{backgroundColor:theirsBg}]}>
        <Text style={[styles.dayText,{color:moreError?t.danger:t.link}]}>{loadingMore?'Loading earlier messages…':moreError?'Couldn’t load. Tap to try again':'Load earlier messages'}</Text>
      </Pressable>
    </View>:null}
  </View>;

  // The wallpaper fills everything under the header, down past the message box to the bottom edge of the screen. The box floats on
  // it; below it, the home-indicator space only while the keyboard is closed (the keyboard covers it when open).
  const bottom=keyboardOpen?8:Math.max(insets.bottom,8);
  return <View style={[styles.safe,{backgroundColor:ground}]}>
    <View style={[styles.header,{backgroundColor:t.surface,borderBottomColor:t.separator,paddingTop:insets.top+6}]}>
      <Pressable onPress={()=>router.back()} accessibilityRole="button" accessibilityLabel="Back to Messages" hitSlop={8} style={({pressed})=>[styles.back,pressed&&{opacity:.6}]}>
        <Icon name="back" size={24} color={t.link} strokeWidth={2.2}/>
      </Pressable>
      <Avatar label={title} icon={avatarIcon} seed={id??title} size={40}/>
      <View style={{flex:1,minWidth:0}}>
        <Text numberOfLines={1} style={[type.bodyStrong,{color:t.ink}]}>{title}</Text>
        <Text numberOfLines={1} accessibilityLiveRegion="polite" style={[styles.status,{color:typing?t.link:live==='offline'?t.warning:t.secondary}]}>{status}</Text>
      </View>
    </View>

    <KeyboardAvoidingView style={styles.safe} behavior={keyboardBehavior('screen')}>
      <ChatWallpaper/>
      <View style={styles.safe}>
        {error?<View style={[styles.alert,{backgroundColor:t.dangerBg}]}><Text accessibilityRole="alert" style={[type.foot,{color:t.danger}]}>{error}</Text></View>:null}
        <FlatList
          ref={listRef}
          inverted
          data={rows}
          keyExtractor={row=>row.key}
          renderItem={renderRow}
          ListFooterComponent={top}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onEndReached={()=>{if(nextCursor&&!loadingMore&&!moreError)void loadMore()}}
          onEndReachedThreshold={0.3}
          onScroll={onScroll}
          scrollEventThrottle={64}
          maintainVisibleContentPosition={{minIndexForVisible:0,autoscrollToTopThreshold:120}}
        />
        {awayFromBottom?<Pressable onPress={()=>listRef.current?.scrollToOffset({offset:0,animated:true})} accessibilityRole="button" accessibilityLabel="Go to the newest message"
          style={[styles.jump,{backgroundColor:t.surface}]}><Icon name="down" size={22} color={t.secondary} strokeWidth={2.2}/></Pressable>:null}
      </View>

      {canWrite&&blockNote?<View accessibilityLiveRegion="polite" style={[styles.blocked,{backgroundColor:t.surface,borderTopColor:t.separator,paddingBottom:12+(keyboardOpen?0:insets.bottom)}]}>
        {sendError?<Text accessibilityRole="alert" style={[styles.hint,{color:t.danger,backgroundColor:t.dangerBg}]}>{sendError}</Text>:null}
        <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
          <Icon name="block" size={18} color={t.secondary} strokeWidth={2}/>
          <Text style={[type.bodyStrong,{flex:1,color:t.ink}]}>{blockNote.title}</Text>
        </View>
        <Text style={[type.sub,{color:t.secondary}]}>{blockNote.body}</Text>
        {blockNote.action==='unblock'||conversation?.bookingId?<Pressable accessibilityRole="button" accessibilityState={{busy:unblocking}} disabled={unblocking} onPress={()=>void resolveBlock()}
          style={({pressed})=>[styles.blockedAction,{backgroundColor:pressed?t.press:t.tint}]}>
          <Text style={[type.bodyStrong,{color:t.link}]}>{unblocking?'Unblocking…':blockNote.actionLabel}</Text>
        </Pressable>:null}
      </View>:canWrite?<View style={[styles.composer,{paddingBottom:bottom}]}>
        {sendError?<Text accessibilityRole="alert" style={[styles.hint,{color:t.danger,backgroundColor:t.dangerBg}]}>{sendError}</Text>
          :notice?<Text accessibilityLiveRegion="polite" style={[styles.hint,{color:noteInk,backgroundColor:noteBg}]}>{notice}</Text>:null}
        <View style={styles.inputRow}>
          <View style={[styles.inputPill,{backgroundColor:theirsBg}]}>
            {/* Never made read-only while sending: on Android that drops the keyboard after every message. */}
            <TextInput accessibilityLabel="Message" multiline value={draft} onChangeText={change} maxLength={10000} blurOnSubmit={false}
              placeholder="Message" placeholderTextColor={t.tertiary} style={[styles.input,{color:t.ink}]}/>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Send message" disabled={sending||empty}
            accessibilityState={{disabled:sending||empty}} onPress={()=>void send()}
            style={({pressed})=>[styles.send,{backgroundColor:t.link,opacity:sending?.6:pressed?.85:1}]}>
            {/* WhatsApp's paper plane, pointing right. */}
            <Svg width={22} height={22} viewBox="0 0 24 24" style={{marginLeft:3}}><Path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.1 15.5 12 3.4 13.9z" fill={t.onLink}/></Svg>
          </Pressable>
        </View>
      </View>:<View style={[styles.readOnly,{backgroundColor:t.surface,borderTopColor:t.separator,paddingBottom:12+(keyboardOpen?0:insets.bottom)}]}>
        <Icon name="eye" size={16} color={t.secondary}/>
        <Text style={[type.foot,{color:t.secondary,flexShrink:1}]}>You can read this chat, but only its members can reply.</Text>
      </View>}
    </KeyboardAvoidingView>
  </View>;
}

/** Invisible room at the end of a message for the time (and, on mine, the ticks) in the corner: figure spaces, a fixed width each. */
const SPACER_THEIRS='\u00A0'+'\u2007'.repeat(7);
const SPACER_MINE='\u00A0'+'\u2007'.repeat(9);

/** A sender's name colour in a group chat (picked from the sender, so it never changes). */
const SENDER_COLORS=['#0F7A7E','#B5531A','#6B4BC4','#2E7D32','#AD2E6B','#1E6FB0'];

const styles=StyleSheet.create({
  safe:{flex:1},
  header:{flexDirection:'row',alignItems:'center',gap:10,paddingLeft:4,paddingRight:16,paddingBottom:8,borderBottomWidth:StyleSheet.hairlineWidth},
  back:{width:40,height:44,alignItems:'center',justifyContent:'center'},
  status:{fontSize:13,lineHeight:17,marginTop:1},
  list:{paddingHorizontal:8,paddingTop:8,paddingBottom:4},
  center:{alignItems:'center',marginVertical:8},
  dayChip:{paddingHorizontal:12,paddingVertical:5,borderRadius:8,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  dayText:{fontSize:12.5,lineHeight:16,fontWeight:'600'},
  note:{flexDirection:'row',gap:6,alignItems:'flex-start',maxWidth:'90%',paddingHorizontal:12,paddingVertical:7,borderRadius:8},
  noteText:{fontSize:12.5,lineHeight:17,textAlign:'center'},
  line:{flexDirection:'row'},
  // Bubbles keep 8 points from the edge for the tail, which pokes out into it.
  lineMine:{justifyContent:'flex-end',paddingRight:8,paddingLeft:48},
  lineTheirs:{justifyContent:'flex-start',paddingLeft:8,paddingRight:48},
  tailMine:{position:'absolute',top:0,right:-8},
  tailTheirs:{position:'absolute',top:0,left:-8},
  bubble:{maxWidth:'100%',minWidth:76,borderRadius:10,paddingHorizontal:9,paddingTop:5,paddingBottom:6,boxShadow:'0px 1px 0.5px 0px rgba(0,0,0,0.10)'},
  sender:{fontSize:13,lineHeight:17,fontWeight:'700',marginBottom:2},
  body:{fontSize:16,lineHeight:21},
  removed:{fontStyle:'italic'},
  spacer:{fontSize:16,color:'transparent'},
  meta:{position:'absolute',right:8,bottom:6,flexDirection:'row',alignItems:'center',gap:3},
  time:{fontSize:11.5,lineHeight:13},
  jump:{position:'absolute',right:12,bottom:10,width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',boxShadow:'0px 2px 6px 0px rgba(0,0,0,0.18)'},
  alert:{marginHorizontal:12,marginTop:8,padding:10,borderRadius:10},
  composer:{paddingHorizontal:8,paddingTop:6,gap:6},
  hint:{alignSelf:'center',fontSize:12.5,lineHeight:16,paddingHorizontal:10,paddingVertical:5,borderRadius:8,overflow:'hidden'},
  inputRow:{flexDirection:'row',alignItems:'flex-end',gap:6},
  inputPill:{flex:1,borderRadius:24,minHeight:48,justifyContent:'center',paddingHorizontal:16,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  input:{fontSize:16,lineHeight:21,maxHeight:126,paddingTop:Platform.OS==='ios'?13:10,paddingBottom:Platform.OS==='ios'?13:10,includeFontPadding:false,textAlignVertical:'center'},
  send:{width:48,height:48,borderRadius:24,alignItems:'center',justifyContent:'center'},
  readOnly:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:16,paddingTop:12,borderTopWidth:StyleSheet.hairlineWidth},
  blocked:{gap:8,paddingHorizontal:16,paddingTop:12,borderTopWidth:StyleSheet.hairlineWidth},
  blockedAction:{alignSelf:'flex-start',minHeight:44,justifyContent:'center',paddingHorizontal:14,borderRadius:22},
});
