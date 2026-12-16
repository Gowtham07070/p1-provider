import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { keyboardBehavior } from '@/ui/keyboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Empty, ErrorState, Loading, ScreenHeader } from '@/components/common/UI';
import { radius, spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { watchConversation, resumeConversations, pauseConversations, sendTyping } from '@/realtime/conversations';
import type { LiveMessage } from '@/realtime/conversation-manager';
import { friendlyError } from '@/services/api';
import { partnerMessaging, type PartnerConversationDetails, type PartnerMessage } from '@/services/partner-messaging';
import { conversationTitle, isUUID, safeMessageBody } from '@/services/provider-readiness.mjs';

// This UUID is a stable retry identifier, not an authentication secret.
const newClientId=()=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
  const n=Math.floor(Math.random()*16);
  return (c==='x'?n:n&3|8).toString(16);
});

export default function ConversationDetails(){
  const {id}=useLocalSearchParams<{id?:string}>();
  const {colors}=useTheme(),{user}=useAuth();
  const [conversation,setConversation]=useState<PartnerConversationDetails>();
  const [items,setItems]=useState<PartnerMessage[]>([]);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
  const [loadingMore,setLoadingMore]=useState(false),[sending,setSending]=useState(false);
  const [draft,setDraft]=useState(''),[error,setError]=useState(''),[sendError,setSendError]=useState('');
  const [moreError,setMoreError]=useState(''),[notice,setNotice]=useState('');
  const [reload,setReload]=useState(0);
  const [live,setLive]=useState<'online'|'offline'|'connecting'>('connecting');
  const [typing,setTyping]=useState(false);
  const [otherReadSeq,setOtherReadSeq]=useState(0);
  const lastSeq=useRef(0);
  const typingStop=useRef<ReturnType<typeof setTimeout>|null>(null);
  const lastTypingStart=useRef(0);
  const remoteTypingStop=useRef<ReturnType<typeof setTimeout>|null>(null);
  const sendLock=useRef(false),draftKey=useRef<{body:string;id:string}|null>(null);
  const accountRef=useRef(user?.id);
  accountRef.current=user?.id;
  useEffect(()=>{
    setConversation(undefined);setItems([]);setNextCursor(null);
    setDraft('');setError('');setSendError('');setNotice('');setTyping(false);setOtherReadSeq(0);
    lastSeq.current=0;draftKey.current=null;setLive('connecting');
  },[id,user?.id]);


  useFocusEffect(useCallback(()=>{
    const ctrl=new AbortController(),owner=user?.id;
    setError('');setLoading(true);
    if(!owner||!isUUID(id)){setLoading(false);setError('Invalid conversation or account reference.');return()=>ctrl.abort()}
    void Promise.all([partnerMessaging.get(id,ctrl.signal),partnerMessaging.messages(id,undefined,ctrl.signal)])
      .then(([details,page])=>{
        if(ctrl.signal.aborted||accountRef.current!==owner)return;
        setConversation(details);
        lastSeq.current=Math.max(lastSeq.current,...page.messages.map(m=>Number(m.seq)||0));
        setItems(old=>{
          const ids=new Map(old.map(row=>[row.id,row]));
          for(const row of page.messages)ids.set(row.id,{...ids.get(row.id),...row});
          return [...ids.values()].sort((a,b)=>Number(b.seq||0)-Number(a.seq||0)||
            Date.parse(b.createdAt)-Date.parse(a.createdAt));
        });
        setNextCursor(page.nextCursor);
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
    try{
      const confirmed=await partnerMessaging.send(id,body,key);
      setItems(previous=>[confirmed,...previous.filter(item=>item.id!==confirmed.id)]);
      setNotice(confirmed.deliveryStatus==='PENDING'?'Your message is pending delivery or moderation.':confirmed.deliveryStatus==='DELIVERED'?'Message delivered.':'Keystone received the message. Check its status.');
      setDraft('');draftKey.current=null;sendTyping(id,false);
      // Display server-confirmed messages and reconcile status after REST submission.
    }catch(cause){setSendError(friendlyError(cause))}
    finally{sendLock.current=false;setSending(false)}
  };
  if(loading&&!conversation)return <Loading variant="chat" label="Loading conversation…"/>;
  if(error&&!conversation)return <ErrorState message={error} onRetry={refresh}/>;
  const rows=[...items].reverse();
  return <SafeAreaView edges={['top']} style={[styles.safe,{backgroundColor:colors.background}]}>
    <KeyboardAvoidingView style={styles.safe} behavior={keyboardBehavior('screen')}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary}/>}>
        <Button title="‹ Messages" tone="outline" onPress={()=>router.back()}/>
        <ScreenHeader title={conversationTitle(conversation||{})} detail={conversation?.type.replaceAll('_',' ')}/>
        <Text style={{color:colors.secondary,fontSize:12}}>{live==='online'?'● Live messages':live==='connecting'?'Connecting…':'Offline · auto-refresh is active'}</Text>
        {typing?<Text accessibilityLiveRegion="polite" style={{color:colors.primary,fontSize:13}}>Someone is typing…</Text>:null}
        {conversation?.contactSharing==='RESTRICTED'?<Card><Text style={[styles.info,{color:colors.secondary}]}>Contact information is protected. Phone numbers and external links may be blocked until authorized booking requirements are met.</Text></Card>:null}
        {conversation?.access==='observer'?<Card><Text style={[styles.info,{color:colors.secondary}]}>This conversation is read-only for your account.</Text></Card>:null}
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
        {nextCursor?<View style={{gap:spacing.sm}}>
          {moreError?<Text accessibilityRole="alert" style={{color:colors.danger}}>{moreError}</Text>:null}
          <Button title={loadingMore?'Loading earlier messages…':'Load earlier messages'} disabled={loadingMore} tone="outline" onPress={()=>void loadMore()}/>
        </View>:null}
        {!rows.length?<Empty title="No messages yet" detail="Messages from authorized conversation participants will appear here."/>:
          rows.map(row=>{
            const mine=row.senderId===user?.id;
            const unavailable=Boolean(row.withdrawnAt||row.moderationHiddenAt||row.body==null);
            return <View key={row.id} style={[styles.bubble,mine?styles.mine:styles.theirs,{backgroundColor:mine?colors.softPrimary:colors.surface,borderColor:colors.border}]}>
              <Text style={[styles.sender,{color:colors.primary}]}>{mine?'You':row.sender?.name||'Event team'}</Text>
              <Text style={[styles.message,{color:colors.text}]}>{unavailable?'Message unavailable':row.body}</Text>
              <Text style={[styles.time,{color:colors.secondary}]}>{row.createdAt?new Date(row.createdAt).toLocaleString('en-IN'):'Time unavailable'}{row.deliveryStatus==='PENDING'?' · Pending':row.senderId===user?.id&&row.seq&&otherReadSeq>=row.seq?' · Read':''}</Text>
            </View>;
          })}
      </ScrollView>
      {conversation?.access==='participant'?<View style={[styles.composer,{backgroundColor:colors.surface,borderTopColor:colors.border}]}>
        {notice?<Text accessibilityLiveRegion="polite" style={{color:colors.success}}>{notice}</Text>:null}
        {sendError?<Text accessibilityRole="alert" style={{color:colors.danger}}>{sendError}</Text>:null}
        <View style={styles.row}>
          <TextInput accessibilityLabel="Message" multiline value={draft} onChangeText={change} editable={!sending} maxLength={10000}
            placeholder="Message your event team…" placeholderTextColor={colors.secondary}
            style={[styles.input,{backgroundColor:colors.input,borderColor:colors.border,color:colors.text}]}/>
          <Pressable accessibilityRole="button" accessibilityLabel="Send message" disabled={sending||!draft.trim()}
            accessibilityState={{disabled:sending||!draft.trim()}} onPress={()=>void send()}
            style={[styles.send,{backgroundColor:colors.primary,opacity:sending||!draft.trim() ? .45 : 1}]}>
            <Ionicons name="send" size={21} color={colors.onPrimary}/>
          </Pressable>
        </View>
      </View>:null}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  safe:{flex:1},content:{padding:spacing.lg,paddingBottom:spacing.xxl,gap:spacing.md,flexGrow:1},
  info:{fontSize:13,lineHeight:20},
  bubble:{padding:spacing.md,borderRadius:radius.md,borderWidth:1,gap:5,maxWidth:'90%'},
  mine:{alignSelf:'flex-end'},theirs:{alignSelf:'flex-start'},
  sender:{fontSize:12,fontWeight:'800'},message:{fontSize:15,lineHeight:22},time:{fontSize:11},
  composer:{padding:spacing.md,borderTopWidth:1,gap:spacing.sm},row:{flexDirection:'row',gap:spacing.sm,alignItems:'flex-end'},
  input:{flex:1,maxHeight:120,minHeight:50,borderRadius:radius.md,borderWidth:1,padding:12,fontSize:15},
  send:{width:50,height:50,borderRadius:radius.md,alignItems:'center',justifyContent:'center'},
});
