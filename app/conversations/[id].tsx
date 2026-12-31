import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Alert, AppState, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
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
import { partnerMessaging, type ChatAction, type PartnerConversationDetails, type PartnerMessage, type QuoteOption, type QuoteOptions, type QuoteSummary } from '@/services/partner-messaging';
import { blockFromError, blockedNotice, chatActionError, chatActions } from '@/services/chat-actions.mjs';
import { ChatActionsSheet } from '@/components/ChatActionsSheet';
import { avatarColors } from '@/components/ConvoRow';
import { MEDIA_WIDTH, MessageMedia } from '@/components/chat/MessageMedia';
import { ChatMediaModals, useChatMedia, type ShownMessage } from '@/components/chat/useChatMedia';
import { mediaSummary, messageMedia, type PickedChatFile } from '@/services/chat-media.mjs';
import { QUOTE_CARD_WIDTH, QuoteCard } from '@/components/chat/QuoteCard';
import { QuoteOptionsSheet } from '@/components/chat/QuoteOptionsSheet';
import {
  ASK_FOR_REQUEST, ASK_FOR_REQUEST_LINE, NO_NEW_QUOTE, QUOTE_ALREADY_SHARED, QUOTE_BURST_MS, REQUEST_ARRIVED, alreadyInChat, askOutcome, cardQuote, cardVersions,
  currentQuotes, debounce, fileQuoteChoices, isQuoteCard, isQuoteChat, mergeQuotes, noQuoteNote, offersFileQuote, quoteChoices, quoteControl, quoteNotice, quotePick,
  quoteRef, quoteStep, reviseChoice,
  type QuoteControl, type QuoteHow, type QuotePick,
} from '@/services/quote-chat.mjs';
import { holdQuoteFile } from '@/services/quote-files.mjs';
import { discardPickedFile } from '@/services/picked-files';
import { isUUID, safeMessageBody } from '@/services/provider-readiness.mjs';
import { conversationKind } from '@/services/tab-view.mjs';
import { ChatWallpaper, chatWallpaperColors } from '@/ui/ChatWallpaper';
import { Button, GRADIENT_120, Icon, LoadError, Logo, Screen, useTokens } from '@/ui';

// This UUID is a stable retry identifier, not an authentication secret.
const newClientId=()=> 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
  const n=Math.floor(Math.random()*16);
  return (c==='x'?n:n&3|8).toString(16);
});

/** The Send quote control last known for each chat (by chat and account), so it is in place the moment the chat opens again. Memory only. */
const quoteOffers=new Map<string,QuoteControl>();

/** `/conversations/support` (Keystone Support pinned in Messages, before its chat exists) opens the partner's one support chat first. */
export default function ConversationScreen(){
  const {id}=useLocalSearchParams<{id?:string}>();
  return id==='support'?<OpenSupport/>:<ConversationDetails/>;
}

/**
 * Keystone opens the partner's support chat (the same one every time after the first) and the chat takes this screen's place, so Back
 * still goes to Messages. A failure says why, with Try again.
 */
function OpenSupport(){
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();
    setError('');
    void partnerMessaging.support(ctrl.signal).then(chat=>{if(!ctrl.signal.aborted)router.replace(`/conversations/${encodeURIComponent(chat.id)}` as never)})
      .catch(cause=>{if(!ctrl.signal.aborted)setError(friendlyError(cause))});
    return()=>ctrl.abort();
  },[attempt]);
  if(error)return <Screen header={{kind:'back',backLabel:'Messages',title:'Keystone Support'}}><LoadError title="Keystone Support didn’t open" error={error} onRetry={()=>setAttempt(x=>x+1)}/></Screen>;
  return <Loading variant="chat" label="Opening Keystone Support…"/>;
}

function ConversationDetails(){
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
  const inputRef=useRef<ComponentRef<typeof TextInput>>(null);
  // Each quotation as Keystone last read it for this partner (GET …/quotes), kept by when it was read, so a card far up the chat is current.
  const [serverQuotes,setServerQuotes]=useState<Map<string,QuoteSummary>>(()=>new Map());
  // The control beside the message box, from the customer's requests: Send quote, "Ask them to send a request", or none (also while unknown).
  const [quoteOffer,setQuoteOffer]=useState<QuoteControl>(()=>quoteOffers.get(`${id}|${user?.id}`)??null);
  // A chat with a customer that this partner writes in as its vendor (not one where this account is the customer): only there are quotes
  // sent, whatever its contact sharing.
  const quoteable=conversation?.id===id&&isQuoteChat(conversation,user?.id);
  // Each look-up of the requests is numbered, so only the newest is shown; the quote reads, from wherever they are set off (see below).
  const offerRead=useRef(0);
  // The requests as last read, with the chat and account they are for: "Send as a quote" is offered from them at once, never after a read.
  const offerSeen=useRef<{key:string;result:QuoteOptions}|null>(null);
  const quoteSync=useRef({quotes:()=>{},all:()=>{}});
  // What "Send as a quote" does with a PDF picked with Document (set further down, once the quote steps exist).
  const fileQuote=useRef<(()=>((file:PickedChatFile)=>void)|null)|null>(null);
  // Another chat or account in this same screen starts from that chat's cache (the first render already did).
  const shownFor=useRef(`${id}|${user?.id}`);
  useEffect(()=>{
    const key=`${id}|${user?.id}`;
    if(shownFor.current===key)return;
    shownFor.current=key;
    const next=chatCache.thread(user?.id,id);
    setConversation(next?.details);setItems(next?.messages??[]);setNextCursor(next?.nextCursor??null);
    setDraft('');setError('');setSendError('');setNotice('');setTyping(false);setOtherReadSeq(0);setMenuOpen(false);setAvatarOpen(false);setQuotePicks(null);
    setServerQuotes(new Map());setQuoteOffer(quoteOffers.get(key)??null);offerRead.current+=1;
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
    const actedBefore=acted.current;
    void Promise.all([partnerMessaging.get(id,ctrl.signal),partnerMessaging.messages(id,undefined,ctrl.signal)])
      .then(([details,page])=>{
        if(ctrl.signal.aborted||accountRef.current!==owner)return;
        // A ⋮ action confirmed while this read was out keeps its result (the read saw the chat from before it).
        setConversation(current=>acted.current!==actedBefore&&current?{...details,pinned:current.pinned,archived:current.archived,blocked:current.blocked}:details);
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
      // The cards' quotations and the customer's requests too: a card far up the chat is not on the page just read, and a request sent
      // since (it posts nothing in the chat) brings Send quote in place of "Ask them to send a request".
      quoteSync.current.all();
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
    // Any change to a quote with a card here (viewed, answered, being revised, another vendor chosen) comes as a bare signal: a burst of
    // them is read once, the cards' quotations and the requests behind Send quote together.
    const quoteBurst=debounce(()=>quoteSync.current.all(),QUOTE_BURST_MS);
    const stop=watchConversation(owner,id,{
      onMessage:incoming,onSystem:incoming,onEdited:patch,onWithdrawn:patch,onModerated:patch,
      onQuote:event=>{if(event.conversationId===id&&accountRef.current===owner)quoteBurst.call()},
      onStatus:setLive,onReconcile:reconcile,getLastSeq:()=>lastSeq.current,
      onRead:item=>{if(item.userId!==owner)setOtherReadSeq(v=>Math.max(v,item.lastReadSeq))},
      onTyping:item=>{
        if(item.userId===owner)return;
        if(remoteTypingStop.current)clearTimeout(remoteTypingStop.current);
        setTyping(item.state==='start');
        if(item.state==='start')remoteTypingStop.current=setTimeout(()=>setTyping(false),4500);
      },
      onAccessRevoked:()=>{setItems([]);setConversation(undefined);setMenuOpen(false);setError('Conversation access was revoked. Return to Messages to refresh your permissions.')},
      onError:message=>setError(message),
    },conversation.access);
    const lifecycle=AppState.addEventListener('change',state=>{if(state==='active'){resumeConversations();reconcile()}else if(state==='background')pauseConversations()});
    const fallback=setInterval(()=>{if(AppState.currentState==='active')reconcile()},25000);
    return()=>{
      stop();lifecycle.remove();clearInterval(fallback);quoteBurst.cancel();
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
  // Photos, videos, documents and places: the paperclip and camera, the messages on their way from this phone, and the viewers. Keystone
  // takes them only where contact sharing is unlocked (support chats, or a booking whose advance is verified).
  const media=useChatMedia({conversationId:id,ownerId:user?.id,ready:conversation?.access==='participant'&&conversation.id===id,
    locked:conversation?.contactSharing!=='UNLOCKED',
    onConfirmed:confirmed=>{
      setItems(previous=>[confirmed,...previous.filter(item=>item.id!==confirmed.id)]);
      setNotice(confirmed.deliveryStatus==='PENDING'?'Keystone is checking your message before it’s delivered.':'');
    },
    onBlocked:block=>setConversation(current=>current?{...current,blocked:block}:current),
    quoteFile:()=>fileQuote.current?.()??null});
  // Those still on their way sit below the rest until Keystone confirms them; one that already came back live is not shown twice.
  const shown=useMemo<ShownMessage[]>(()=>{
    const arrived=new Set(items.map(m=>m.clientMessageId).filter(Boolean));
    return [...media.outgoing.filter(m=>!arrived.has(m.id)),...items];
  },[media.outgoing,items]);
  const rows=useMemo(()=>chatRows(shown),[shown]);
  // Each quotation's current summary: of those on the messages and Keystone's read of the chat's quotes, the one read last. Every card for
  // it shows the customer's latest answer.
  const quotes=useMemo(()=>currentQuotes(items,serverQuotes),[items,serverQuotes]);
  // The versions each quotation has cards for here (one per version sent): the newest is the one the customer was sent last.
  const sentVersions=useMemo(()=>cardVersions(items),[items]);
  const insets=useSafeAreaInsets();
  const keyboardOpen=useKeyboardVisible();
  const ground=chatWallpaperColors(scheme).ground;
  // While this chat is open, the moment the keyboard opens or closes shows the chat's own colour, never a white band.
  useFocusEffect(useCallback(()=>{setKeyboardBackdrop(ground);return()=>setKeyboardBackdrop(null)},[ground]));
  const listRef=useRef<FlatList<ChatRow<ShownMessage>>>(null);
  const [awayFromBottom,setAwayFromBottom]=useState(false);
  const [unblocking,setUnblocking]=useState(false);
  // The chat's ⋮ menu: the same pin, archive, block and delete as a long press on the chat in Messages.
  const [menuOpen,setMenuOpen]=useState(false);
  // The avatar shown large, from a tap on the chat's name.
  const [avatarOpen,setAvatarOpen]=useState(false);
  /** A ⋮ action is on its way (one at a time); how many have been confirmed (a details read that set off before one must not undo it); and
   * whether this chat is still the screen in front (to go back only from here). */
  const acting=useRef(false),acted=useRef(0),inFront=useRef(false);
  useFocusEffect(useCallback(()=>{inFront.current=true;return()=>{inFront.current=false}},[]));
  // Send quote: the customer's requests to pick from (when there are several, or how to write the only one), with the key of a PDF picked
  // in the chat to send as the quote; and a look-up or send on its way (one at a time).
  const [quotePicks,setQuotePicks]=useState<{options:QuoteOption[];file:string|null}|null>(null);
  const [quoting,setQuoting]=useState(false);
  const quoteLock=useRef(false);
  /** The cards' quotations as Keystone sees them now; an answer read earlier than what the chat already holds changes nothing. */
  const readQuotes=(owner:string)=>{
    if(!id)return;
    const key=`${id}|${owner}`;
    void partnerMessaging.quotes(id).then(fresh=>{if(accountRef.current===owner&&shownFor.current===key)setServerQuotes(old=>mergeQuotes(old,fresh))}).catch(()=>undefined);
  };
  /** The control the customer's requests allow beside the message box, kept for the next time this chat opens. */
  const showOffer=(owner:string,result:QuoteOptions)=>{
    const control=quoteControl(result);
    quoteOffers.set(`${id}|${owner}`,control);setQuoteOffer(control);offerSeen.current={key:`${id}|${owner}`,result};
  };
  const readOffer=(owner:string)=>{
    if(!id)return;
    const key=`${id}|${owner}`,read=offerRead.current+=1;
    void partnerMessaging.quoteOptions(id).then(result=>{if(read===offerRead.current&&accountRef.current===owner&&shownFor.current===key)showOffer(owner,result)}).catch(()=>undefined);
  };
  quoteSync.current={
    quotes:()=>{if(quoteable&&user?.id)readQuotes(user.id)},
    all:()=>{if(quoteable&&user?.id){readQuotes(user.id);readOffer(user.id)}},
  };
  // Both are read whenever the chat comes into view (so also on coming back from the quote form) and on each reload.
  useFocusEffect(useCallback(()=>{quoteSync.current.all()},[quoteable,id,user?.id,reload]));
  const onScroll=(e:NativeSyntheticEvent<NativeScrollEvent>)=>{const away=e.nativeEvent.contentOffset.y>320;if(away!==awayFromBottom)setAwayFromBottom(away)};

  // A full placeholder only when nothing is known about this chat yet (opened from a link, not from the list).
  if(loading&&!conversation&&!summary)return <Loading variant="chat" label="Loading conversation…"/>;
  if(error&&!conversation)return <Screen header={{kind:'back',backLabel:'Messages'}}><LoadError title="This chat didn’t load" error={error} onRetry={refresh}/></Screen>;

  const known=conversation??summary;
  const isSupport=known?.type==='CUSTOMER_SUPPORT';
  const title=isSupport?'Keystone Support':chatTitle(known,user?.id);
  const group=otherNames(known,user?.id).length>1;
  const mineBg=scheme==='dark'?'#11504F':'#CDF2E6';
  const theirsBg=scheme==='dark'?'#202426':'#FFFFFF';
  const noteBg=scheme==='dark'?'#2B2717':'#FFF3C9';
  const noteInk=scheme==='dark'?'#E9DDA8':'#5C4A0E';
  const status=typing?'typing…':live==='online'?(isSupport?'Keystone team':conversationKind(known?.type)):live==='connecting'?'Connecting…':'Offline · reconnecting';
  const avatar=avatarColors(title);
  // Until the chat's details arrive the box is shown (so nothing jumps), but sending waits for them.
  const canWrite=conversation?conversation.access==='participant':true;
  // A booking chat blocked either way round shows why, and what to do, in place of the message box.
  const blockNote=blockedNotice(conversation?.blocked,title);
  const menuItem=conversation&&conversation.access==='participant'&&conversation.id===id?conversation:null;
  const hasMenu=Boolean(menuItem&&chatActions(menuItem,title).length);
  /**
   * An action from the ⋮ menu, as in WhatsApp: archive and delete go back to Messages (which shows the change as it comes back into view),
   * pin and block stay here.
   */
  const actFromMenu=async(key:ChatAction)=>{
    const owner=user?.id;
    if(!id||!owner||acting.current)return;
    acting.current=true;setSendError('');
    try{
      const result=await partnerMessaging.act(id,key);
      if(accountRef.current!==owner)return;
      acted.current+=1;
      chatCache.noteAction(owner,id,key,result.blocked??null);
      if(key==='archive'||key==='unarchive')setConversation(current=>current?{...current,archived:key==='archive',pinned:key==='archive'?false:current.pinned}:current);
      if(key==='archive'||key==='delete'){
        if(key==='delete')chatCache.forget(owner,id);
        // Back to Messages only from this chat: not if the partner already left it while Keystone answered.
        if(inFront.current&&shownFor.current===`${id}|${owner}`){if(router.canGoBack())router.back();else router.replace('/messages' as never)}
        return;
      }
      if(key==='pin'||key==='unpin')setConversation(current=>current?{...current,pinned:key==='pin'}:current);
      if(key==='block'||key==='unblock')setConversation(current=>current?{...current,blocked:key==='block'?'BY_ME':result.blocked??null}:current);
    }catch(cause){if(accountRef.current===owner)setSendError(chatActionError(cause))}
    finally{acting.current=false}
  };
  const resolveBlock=async()=>{
    if(!blockNote||!id)return;
    if(blockNote.action==='booking'){if(conversation?.bookingId)router.push(`/bookings/${encodeURIComponent(conversation.bookingId)}` as never);return}
    setUnblocking(true);setSendError('');
    try{const result=await partnerMessaging.act(id,'unblock');setConversation(current=>current?{...current,blocked:result.blocked??null}:current)}
    catch(cause){setSendError(chatActionError(cause))}
    finally{setUnblocking(false)}
  };
  // Send quote is offered in a chat with a customer whatever its contact sharing (unlike the paperclip): a quote card carries no contact
  // details. It shows only while one of the customer's requests has something to do; with no request at all, "Ask them to send a request".
  const offer=quoteable?quoteOffer:null;
  /** The newest messages read again and merged in, so the card Keystone just posted is on screen at once. Returns their ids. */
  const pullNewest=async(owner:string)=>{
    if(!id)return new Set<string>();
    const page=await partnerMessaging.messages(id);
    if(accountRef.current!==owner)return new Set<string>();
    lastSeq.current=Math.max(lastSeq.current,...page.messages.map(m=>Number(m.seq)||0));
    setItems(old=>mergeMessages(old,page.messages));
    return new Set(page.messages.map(m=>m.id));
  };
  // A card opens its quote (and comes back to this chat once sent from there).
  const openQuote=(quotationId:string)=>router.push({pathname:'/quotations/[quotationId]',params:{quotationId,conversationId:id}} as never);
  /** An open quote's card posted again in this chat (Keystone keeps one card per version: one already here stays the only one). */
  const shareQuote=async(quotationId:string)=>{
    const owner=user?.id;
    if(!id||!owner||quoteLock.current)return;
    quoteLock.current=true;setQuoting(true);setSendError('');setNotice('');
    // What was on screen before asking: the card Keystone posts usually comes in live before its answer does, and is still a new one.
    const before=new Set(itemsRef.current.map(m=>m.id));
    try{
      const sent=await partnerMessaging.sendQuote(quotationId);
      if(accountRef.current!==owner)return;
      const newest=await pullNewest(owner).catch(()=>null);
      if(accountRef.current!==owner)return;
      quoteSync.current.all();
      if(alreadyInChat(before,sent.messageId,newest))setNotice(QUOTE_ALREADY_SHARED);
    }catch(cause){
      if(accountRef.current!==owner)return;
      // Refused because the chat is blocked: the reason replaces the message box, as for a message.
      const block=blockFromError(cause);
      if(block){setConversation(current=>current?{...current,blocked:block}:current);return}
      setSendError(friendlyError(cause));
    }
    finally{quoteLock.current=false;setQuoting(false)}
  };
  /**
   * What a request's action does: the quote form (a new quote, or a new version of one, in the way picked, or with a PDF picked here), or a
   * draft's own screen (both come back here once sent), or the card again at once.
   */
  const quoteFor=(option:QuoteOption,how?:QuoteHow)=>{
    const step=id?quoteStep(option,id,how):null;
    if(!step)return;
    if(step.kind==='form'){router.push({pathname:'/quotations/create',params:step.params} as never);return}
    // A draft is sent from its own screen, which first checks its PDF and its valid-until date.
    if(step.kind==='open'){openQuote(step.quotationId);return}
    void shareQuote(step.quotationId);
  };
  /**
   * Send quote: the customer's requests read again, so the choice is current (and the control with it). None to act on: a word why. One
   * whose only step is sending its draft or sharing its quote again: straight to it. More, or one that asks something next: the sheet (to
   * pick the request; what to do with an open quote: share it again, or send a new quote that replaces it; or how to write a quote, new or a
   * new one after a decline: the partner's own PDF, or the details).
   */
  const openQuotes=async()=>{
    const owner=user?.id;
    if(!id||!owner||quoteLock.current)return;
    quoteLock.current=true;setQuoting(true);setSendError('');setNotice('');
    // This answer is the newest: one read in the background before it changes nothing.
    offerRead.current+=1;
    let next:QuotePick={kind:'none'};
    try{
      const result=await partnerMessaging.quoteOptions(id);
      if(accountRef.current!==owner)return;
      showOffer(owner,result);
      next=quotePick(quoteChoices(result));
      if(next.kind==='none')setNotice(noQuoteNote(result));
      else if(next.kind==='sheet')setQuotePicks({options:next.options,file:null});
    }catch(cause){if(accountRef.current===owner)setSendError(friendlyError(cause))}
    finally{quoteLock.current=false;setQuoting(false)}
    if(next.kind==='go')quoteFor(next.option);
  };
  /**
   * A card's Revise, or its "Send a new quote" (declined, withdrawn or expired): a new version of that quote, as "Send a new quote" in the
   * Send quote sheet does it. The customer's requests are read again, so it is current: Keystone still takes one there, so the sheet opens
   * at how to write it (upload your PDF, or enter the details), then the form for the new version, which comes back here as its card. No
   * longer (approved, another vendor chosen, the request closed): a word why.
   */
  const newQuote=async(quotationId:string)=>{
    const owner=user?.id;
    if(!id||!owner||quoteLock.current)return;
    const key=`${id}|${owner}`;
    quoteLock.current=true;setQuoting(true);setSendError('');setNotice('');
    offerRead.current+=1;
    try{
      const result=await partnerMessaging.quoteOptions(id);
      if(accountRef.current!==owner||shownFor.current!==key)return;
      showOffer(owner,result);
      const choice=reviseChoice(result,quotationId);
      if(choice)setQuotePicks({options:[choice],file:null});
      else setNotice(NO_NEW_QUOTE);
    }catch(cause){if(accountRef.current===owner&&shownFor.current===key)setSendError(friendlyError(cause))}
    finally{quoteLock.current=false;setQuoting(false)}
  };
  /**
   * "Ask them to send a request": the requests are read again first. The customer sent one since: Send quote shows, and a word says so.
   * Otherwise (also when they could not be read) a short, polite line goes in the message box, for the partner to send or change. It is
   * never sent by itself.
   */
  const askForRequest=async()=>{
    const owner=user?.id;
    if(!id||!owner||quoteLock.current)return;
    quoteLock.current=true;setQuoting(true);setSendError('');setNotice('');
    offerRead.current+=1;
    let control:QuoteControl='ASK';
    try{
      const result=await partnerMessaging.quoteOptions(id);
      if(accountRef.current!==owner||shownFor.current!==`${id}|${owner}`)return;
      showOffer(owner,result);
      control=quoteControl(result);
    }catch{/* Not read: asking for a request is still the thing to do. */}
    finally{quoteLock.current=false;setQuoting(false)}
    if(accountRef.current!==owner||shownFor.current!==`${id}|${owner}`)return;
    if(askOutcome(control)==='NOTICE'){setNotice(REQUEST_ARRIVED);return}
    // Anything typed meanwhile stays.
    setDraft(current=>current||ASK_FOR_REQUEST_LINE);draftKey.current=null;
    inputRef.current?.focus();
  };
  /**
   * "Send as a quote" tapped: the customer's requests read again, to pick the one the PDF is the quote for (no quote yet, a draft, or a new
   * quote on one quoted before: declined, withdrawn, expired, or open, which the new one replaces and the form sends in one go). One: its
   * form opens in PDF mode with the file. More: pick it in the sheet. None now, or not read: a word why, and the file goes.
   */
  const quoteWithFile=async(owner:string,key:string,file:PickedChatFile)=>{
    if(!id){discardPickedFile(file.uri);return}
    // Another quote step is still going (a share, Send quote): said, rather than the tap doing nothing.
    if(quoteLock.current){discardPickedFile(file.uri);setNotice('Your last quote step is still going. Try again in a moment.');return}
    quoteLock.current=true;setQuoting(true);setSendError('');setNotice('');
    offerRead.current+=1;
    let choices:QuoteOption[]=[];
    try{
      const result=await partnerMessaging.quoteOptions(id);
      if(accountRef.current===owner&&shownFor.current===key){
        showOffer(owner,result);
        choices=fileQuoteChoices(result);
        if(!choices.length)setNotice(noQuoteNote(result));
      }
    }catch(cause){if(accountRef.current===owner&&shownFor.current===key)setSendError(friendlyError(cause))}
    finally{quoteLock.current=false;setQuoting(false)}
    // The form takes the file by a key held in memory, never by its path in the route. Only while this chat is still in front: a late
    // answer never opens the form over a screen the partner has gone on to.
    const held=choices.length&&inFront.current&&accountRef.current===owner&&shownFor.current===key?holdQuoteFile(file):null;
    if(!held){discardPickedFile(file.uri);return}
    if(choices.length===1)quoteFor(choices[0],{file:held});
    else setQuotePicks({options:choices,file:held});
  };
  /**
   * "Send as a quote", for a PDF picked with Document: decided at once from the requests this chat last read (on focus, each reconcile and
   * every 25 s), so the confirm step never waits on Keystone. Offered only while Send quote shows and, by that read, one request can take it.
   */
  fileQuote.current=()=>{
    const owner=user?.id;
    if(!id||!owner||!quoteable||quoteLock.current)return null;
    const key=`${id}|${owner}`;
    if(!offersFileQuote(offer,offerSeen.current?.key===key?offerSeen.current.result:null))return null;
    return (file:PickedChatFile)=>{void quoteWithFile(owner,key,file)};
  };
  const empty=!draft.trim()||!conversation;

  const renderRow=({item}:{item:ChatRow<ShownMessage>})=>{
    if(item.kind==='day')return <View style={styles.center}><View style={[styles.dayChip,{backgroundColor:theirsBg}]}><Text style={[styles.dayText,{color:t.secondary}]}>{item.label}</Text></View></View>;
    const row=item.message;
    // A line about a quote reads with the customer's reason when they declined it ("Quote declined: Price is too high").
    if(item.kind==='system')return <View style={styles.center}><View style={[styles.note,{backgroundColor:noteBg}]}><Text style={[styles.noteText,{color:noteInk}]}>{quoteNotice(row,quotes)||'Conversation update'}</Text></View></View>;
    const mine=row.senderId===user?.id;
    const removed=Boolean(row.withdrawnAt||row.moderationHiddenAt||row.body==null);
    const mark=deliveryMark(row,user?.id,otherReadSeq);
    const sender=row.sender?.name||'Event team';
    // The time and the ticks, in the bubble's bottom-right corner.
    const meta=<View style={styles.meta}>
        <Text style={[styles.time,{color:t.secondary}]}>{bubbleTime(row.createdAt)}</Text>
        {mark==='pending'?<Icon name="clock" size={13} color={t.secondary} strokeWidth={2}/>
          :mark?<Icon name="checks" size={15} color={mark==='read'?(scheme==='dark'?'#53BDEB':'#1E88C9'):t.secondary} strokeWidth={2}/>:null}
    </View>;
    // A quote card: the quote as it stands now, in a bubble of its own as wide as a photo, with the time and ticks under it.
    const quoteCard=isQuoteCard(row)?quoteRef(row):null;
    if(quoteCard){
      const bg=mine?mineBg:theirsBg;
      return <View style={[styles.line,mine?styles.lineMine:styles.lineTheirs,{marginTop:item.first?8:2}]}>
        <View style={[styles.bubble,styles.quoteBubble,{backgroundColor:bg},item.first&&(mine?{borderTopRightRadius:0}:{borderTopLeftRadius:0})]}>
          {item.first?<Svg width={8} height={13} style={mine?styles.tailMine:styles.tailTheirs}>
            <Path d={mine?'M0 0H8C6.4 1.6 2.2 6.6 0 12.5Z':'M8 0H0C1.6 1.6 5.8 6.6 8 12.5Z'} fill={bg}/>
          </Svg>:null}
          <QuoteCard reference={quoteCard} quote={cardQuote(quoteCard,quotes)} versions={sentVersions.get(quoteCard.id)} when={`${bubbleTime(row.createdAt)}${mark==='read'?', read':mark==='pending'?', waiting':''}`}
            onOpen={()=>openQuote(quoteCard.id)} onRevise={()=>void newQuote(quoteCard.id)}/>
          <View style={styles.mediaFoot}/>
          {meta}
        </View>
      </View>;
    }
    // Photos, videos, documents or a place: drawn in the bubble above the caption (the message's text, which may be empty).
    const hasMedia=!removed&&messageMedia(row).any;
    const caption=row.body?.trim()?row.body:'';
    const said=removed?'message removed':[hasMedia?mediaSummary(row):'',caption].filter(Boolean).join(', ');
    const spoken=`${mine?'You':sender}: ${said}. ${bubbleTime(row.createdAt)}${mark==='read'?', read':mark==='pending'?', waiting':''}`;
    // The caption, the time and the ticks: under the media they are read as one (who sent it, what it carries, and whether it was read).
    const foot=<>
        {hasMedia&&!caption?<View style={styles.mediaFoot}/>:<Text selectable={!removed} style={[styles.body,removed&&styles.removed,hasMedia&&styles.caption,{color:removed?t.secondary:t.ink}]}>
          {removed?'This message was removed':row.body}
          <Text style={styles.spacer}>{mine?SPACER_MINE:SPACER_THEIRS}</Text>
        </Text>}
        {meta}
    </>;
    return <View style={[styles.line,mine?styles.lineMine:styles.lineTheirs,{marginTop:item.first?8:2}]}>
      {/* A bubble with media is not one block for the screen reader: its photos, documents and place are each opened on their own. */}
      <View style={[styles.bubble,{backgroundColor:mine?mineBg:theirsBg},
        item.first&&(mine?{borderTopRightRadius:0}:{borderTopLeftRadius:0}),
        // As wide as its media (which reach 3 points from its edges), so a long caption wraps under them instead of widening it.
        hasMedia&&{width:MEDIA_WIDTH+6}]}
        accessible={!hasMedia} accessibilityLabel={hasMedia?undefined:spoken}>
        {/* WhatsApp's tail: the first bubble of a group points at its sender from the top corner. */}
        {item.first?<Svg width={8} height={13} style={mine?styles.tailMine:styles.tailTheirs}>
          <Path d={mine?'M0 0H8C6.4 1.6 2.2 6.6 0 12.5Z':'M8 0H0C1.6 1.6 5.8 6.6 8 12.5Z'} fill={mine?mineBg:theirsBg}/>
        </Svg>:null}
        {item.first&&!mine&&isSupport?<Text style={[styles.sender,{color:t.link}]}>{row.sender?.name||'Keystone'}</Text>
          :item.first&&!mine&&group?<Text style={[styles.sender,{color:SENDER_COLORS[hueIndex(row.senderId)]}]}>{sender}</Text>:null}
        {/* The time sits in the bubble's bottom-right corner. An invisible spacer at the end of the text keeps room for it, so a short
            message shares its line with the time and a long one pushes the time onto a line of its own, as in WhatsApp. */}
        {hasMedia&&id?<MessageMedia message={row} conversationId={id} token={media.token} renewToken={media.renewToken} onOpen={media.open}
          opening={media.opening} onRetry={media.retry} onRemove={media.remove}/>:null}
        {hasMedia?<View style={styles.mediaText} accessible accessibilityLabel={spoken}>{foot}</View>:foot}
      </View>
    </View>;
  };

  // Drawn bottom-up, so the "top" of the list (older messages, the privacy note) is its footer.
  // As in the customer app: the earlier messages button, then the privacy note, a problem with Try again, and an empty chat's hello.
  const top=<View style={{paddingTop:12,gap:8,marginBottom:4}}>
    {nextCursor?<View style={{alignItems:'center',marginTop:4}}>
      <Button label={loadingMore?'Loading earlier messages…':moreError?'Couldn’t load. Try again':'Load earlier messages'} variant="secondary" size="sm" disabled={loadingMore} onPress={()=>void loadMore()} style={{alignSelf:'center'}}/>
    </View>:null}
    {/* One notice, as in WhatsApp: the privacy note only when Keystone's own opening notice is not already in the chat. */}
    {conversation?.contactSharing==='RESTRICTED'&&!rows.some(row=>row.kind==='system')?<View style={{alignItems:'center',marginTop:6}}><View style={[styles.note,{backgroundColor:noteBg}]}>
      <Icon name="lock" size={13} color={noteInk} strokeWidth={2}/>
      <Text style={[styles.noteText,{color:noteInk,flexShrink:1}]}>Contact details hidden until booked</Text>
    </View></View>:null}
    {error?<View style={{marginHorizontal:12}}><LoadError title="Conversation needs attention" error={error} onRetry={refresh}/></View>:null}
    {loading&&!items.length?<View accessibilityLabel="Loading messages" accessibilityRole="progressbar" style={styles.center}><View style={[styles.dayChip,{backgroundColor:theirsBg}]}><Text style={[styles.dayText,{color:t.secondary}]}>Loading messages…</Text></View></View>
      :!loading&&!rows.length&&!error&&conversation?<View style={styles.center}><View style={[styles.note,{backgroundColor:theirsBg}]}><Text style={[styles.noteText,{color:t.secondary}]}>No messages yet. Say hello below.</Text></View></View>:null}
  </View>;

  // The wallpaper fills everything under the header, down past the message box to the bottom edge of the screen. The box floats on
  // it; below it, the home-indicator space only while the keyboard is closed (the keyboard covers it when open).
  const bottom=keyboardOpen?8:Math.max(insets.bottom,8);
  return <View style={[styles.safe,{backgroundColor:ground}]}>
    <View style={[styles.header,{backgroundColor:t.foundation,borderBottomColor:t.separator,paddingTop:insets.top+2}]}>
      <Pressable onPress={()=>{if(router.canGoBack())router.back();else router.replace('/messages' as never)}} accessibilityRole="button" accessibilityLabel="Back to Messages" hitSlop={6} style={({pressed})=>[styles.back,pressed&&{opacity:.6}]}>
        <Icon name="back" size={26} color={t.link} strokeWidth={2.2}/>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="View conversation avatar" onPress={()=>setAvatarOpen(true)} style={styles.who}>
        <LinearGradient colors={isSupport?t.brandGradient:avatar.colors} start={{x:0.33,y:0}} end={{x:0.67,y:1}} style={styles.avatar}>
          {isSupport?<Logo size={26} rounded={6}/>:<Text style={styles.avatarText}>{avatar.initial}</Text>}
        </LinearGradient>
        <View style={{flex:1,minWidth:0}}>
          <Text numberOfLines={1} style={[styles.name,{color:t.ink}]}>{title}</Text>
          <Text numberOfLines={1} accessibilityLiveRegion="polite" style={[styles.status,{color:typing?t.link:live==='offline'?t.warning:t.secondary}]}>{status}</Text>
        </View>
      </Pressable>
      {/* WhatsApp's ⋮: the same pin, archive, block and delete as a long press on the chat in Messages. */}
      {hasMenu?<Pressable onPress={()=>setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="Chat options" hitSlop={8}
        style={({pressed})=>[styles.menu,pressed&&{backgroundColor:t.press}]}>
        <Icon name="more" size={24} color={t.ink} strokeWidth={2.6}/>
      </Pressable>:null}
    </View>
    {menuOpen&&menuItem?<ChatActionsSheet item={menuItem} name={title} onClosed={()=>setMenuOpen(false)} onAction={key=>void actFromMenu(key)}/>:null}
    {quotePicks?<QuoteOptionsSheet options={quotePicks.options} file={Boolean(quotePicks.file)} onClosed={()=>setQuotePicks(null)}
      onPick={(option,mode)=>quoteFor(option,{mode,file:quotePicks.file})}/>:null}
    {id?<ChatMediaModals media={media} conversationId={id} title={title}/>:null}

    <KeyboardAvoidingView style={styles.safe} behavior={keyboardBehavior('screen')}>
      <ChatWallpaper/>
      <View style={styles.safe}>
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

      {/* A blocked chat, and one this partner can only read, say so in a card floating where the message box would be (as in the customer app). */}
      {canWrite&&blockNote?<View style={[styles.composer,{paddingBottom:bottom}]}>
        {sendError?<Text accessibilityRole="alert" style={[styles.hint,{color:t.danger,backgroundColor:t.dangerBg}]}>{sendError}</Text>:null}
        <View accessibilityLiveRegion="polite" style={[styles.card,{backgroundColor:theirsBg}]}>
          <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
            <Icon name="block" size={18} color={t.secondary} strokeWidth={2}/>
            <Text style={[styles.cardTitle,{color:t.ink}]}>{blockNote.title}</Text>
          </View>
          <Text style={[styles.cardBody,{color:t.secondary}]}>{blockNote.body}</Text>
          {blockNote.action==='unblock'||conversation?.bookingId?<Button label={unblocking?'Unblocking…':blockNote.actionLabel} variant="secondary" busy={unblocking} onPress={()=>void resolveBlock()}/>:null}
        </View>
      </View>:canWrite?<View style={[styles.composer,{paddingBottom:bottom}]}>
        {sendError?<Text accessibilityRole="alert" style={[styles.hint,{color:t.danger,backgroundColor:t.dangerBg}]}>{sendError}</Text>
          :notice?<Text accessibilityLiveRegion="polite" style={[styles.hint,{color:noteInk,backgroundColor:noteBg}]}>{notice}</Text>:null}
        {/* No request between them yet: in place of Send quote, a line to ask for one (put in the box, for the partner to send). */}
        {offer==='ASK'&&!draft?<Pressable onPress={()=>void askForRequest()} disabled={quoting} accessibilityRole="button" accessibilityLabel={ASK_FOR_REQUEST}
          accessibilityHint="Puts a message asking for one in the message box, for you to send" accessibilityState={{disabled:quoting,busy:quoting}} hitSlop={4}
          style={({pressed})=>[styles.ask,{backgroundColor:theirsBg},(pressed||quoting)&&{opacity:.6}]}>
          <Icon name="receipt" size={16} color={t.link} strokeWidth={2}/>
          <Text style={[styles.askText,{color:t.link}]}>{ASK_FOR_REQUEST}</Text>
        </Pressable>:null}
        <View style={styles.inputRow}>
          <View style={[styles.inputPill,{backgroundColor:theirsBg}]}>
            {/* Never made read-only while sending: on Android that drops the keyboard after every message. */}
            <TextInput accessibilityLabel="Message" ref={inputRef} multiline value={draft} onChangeText={change} maxLength={10000} blurOnSubmit={false}
              placeholder="Message" placeholderTextColor={t.tertiary} style={[styles.input,{color:t.ink}]}/>
            {/* WhatsApp's paperclip and, while nothing is typed, its camera, inside the box. */}
            <Pressable onPress={media.openAttach} accessibilityRole="button" accessibilityLabel="Attach a document, photo, video or location" hitSlop={4}
              style={({pressed})=>[styles.pillButton,pressed&&{opacity:.6}]}>
              <Icon name="clip" size={22} color={t.secondary} strokeWidth={2}/>
            </Pressable>
            {/* Send quote, like WhatsApp's ₹ beside the paperclip (and, like the camera, out of the way while typing). */}
            {offer==='SEND'&&!draft?<Pressable onPress={()=>void openQuotes()} disabled={quoting} accessibilityRole="button" accessibilityLabel="Send quote"
              accessibilityState={{disabled:quoting,busy:quoting}} hitSlop={4} style={({pressed})=>[styles.pillButton,(pressed||quoting)&&{opacity:.5}]}>
              <Icon name="receipt" size={22} color={t.secondary} strokeWidth={2}/>
            </Pressable>:null}
            {!draft?<Pressable onPress={media.openCamera} accessibilityRole="button" accessibilityLabel="Take a photo or video" hitSlop={4}
              style={({pressed})=>[styles.pillButton,pressed&&{opacity:.6}]}>
              <Icon name="camera" size={22} color={t.secondary} strokeWidth={2}/>
            </Pressable>:null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Send message" disabled={sending||empty}
            accessibilityState={{disabled:sending||empty,busy:sending}} onPress={()=>void send()}
            style={({pressed})=>[styles.send,{opacity:!conversation?.5:pressed?.85:1}]}>
            <LinearGradient colors={t.buttonFace} start={GRADIENT_120.start} end={GRADIENT_120.end} style={styles.sendFace}>
              {/* WhatsApp's paper plane, pointing right. */}
              <Svg width={22} height={22} viewBox="0 0 24 24" style={{marginLeft:3}}><Path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.1 15.5 12 3.4 13.9z" fill={t.onAction}/></Svg>
            </LinearGradient>
          </Pressable>
        </View>
      </View>:<View style={[styles.composer,{paddingBottom:bottom}]}>
        <View style={[styles.card,styles.readOnly,{backgroundColor:theirsBg}]}>
          <Icon name="eye" size={16} color={t.secondary}/>
          <Text style={[styles.cardBody,{color:t.secondary,flexShrink:1}]}>You can read this chat, but only its members can reply.</Text>
        </View>
      </View>}
    </KeyboardAvoidingView>
    {/* Tapping the name shows the avatar large, as in the customer app. */}
    <Modal visible={avatarOpen} transparent animationType="fade" onRequestClose={()=>setAvatarOpen(false)}>
      <Pressable accessibilityLabel="Close avatar viewer" onPress={()=>setAvatarOpen(false)} style={styles.viewer}>
        <LinearGradient colors={isSupport?t.brandGradient:avatar.colors} start={{x:0.33,y:0}} end={{x:0.67,y:1}} style={styles.viewerAvatar}>
          {isSupport?<Logo size={140} rounded={28}/>:<Text style={styles.viewerInitial}>{avatar.initial}</Text>}
        </LinearGradient>
        <Text style={styles.viewerName}>{title}</Text>
      </Pressable>
    </Modal>
  </View>;
}

/** Invisible room at the end of a message for the time (and, on mine, the ticks) in the corner: figure spaces, a fixed width each. */
const SPACER_THEIRS='\u00A0'+'\u2007'.repeat(7);
const SPACER_MINE='\u00A0'+'\u2007'.repeat(9);

/** A sender's name colour in a group chat (picked from the sender, so it never changes). */
const SENDER_COLORS=['#0F7A7E','#B5531A','#6B4BC4','#2E7D32','#AD2E6B','#1E6FB0'];

const styles=StyleSheet.create({
  safe:{flex:1},
  header:{flexDirection:'row',alignItems:'center',gap:8,paddingLeft:4,paddingRight:12,paddingBottom:10,borderBottomWidth:StyleSheet.hairlineWidth},
  back:{width:40,height:44,alignItems:'center',justifyContent:'center'},
  who:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:10},
  avatar:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  avatarText:{color:'#FFFFFF',fontWeight:'700',fontSize:16},
  name:{fontSize:16,lineHeight:20,fontWeight:'700'},
  status:{fontSize:14,lineHeight:18,marginTop:1},
  list:{paddingHorizontal:8,paddingTop:8,paddingBottom:4},
  center:{alignItems:'center',marginVertical:8},
  dayChip:{paddingHorizontal:12,paddingVertical:5,borderRadius:8,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  dayText:{fontSize:12,lineHeight:15,fontWeight:'600'},
  note:{flexDirection:'row',gap:6,alignItems:'flex-start',maxWidth:'90%',paddingHorizontal:12,paddingVertical:7,borderRadius:8},
  noteText:{fontSize:12,lineHeight:16,textAlign:'center'},
  line:{flexDirection:'row'},
  // Bubbles keep 8 points from the edge for the tail, which pokes out into it.
  lineMine:{justifyContent:'flex-end',paddingRight:8,paddingLeft:48},
  lineTheirs:{justifyContent:'flex-start',paddingLeft:8,paddingRight:48},
  tailMine:{position:'absolute',top:0,right:-8},
  tailTheirs:{position:'absolute',top:0,left:-8},
  bubble:{maxWidth:'100%',minWidth:76,borderRadius:10,paddingHorizontal:9,paddingTop:5,paddingBottom:6,boxShadow:'0px 1px 0.5px 0px rgba(0,0,0,0.10)'},
  sender:{fontSize:14,lineHeight:18,fontWeight:'700',marginBottom:2},
  body:{fontSize:16,lineHeight:21},
  removed:{fontStyle:'italic'},
  spacer:{fontSize:16,color:'transparent'},
  meta:{position:'absolute',right:8,bottom:6,flexDirection:'row',alignItems:'center',gap:3},
  time:{fontSize:12,lineHeight:14},
  jump:{position:'absolute',right:12,bottom:10,width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',boxShadow:'0px 2px 6px 0px rgba(0,0,0,0.18)'},
  composer:{paddingHorizontal:8,paddingTop:6,gap:6},
  hint:{alignSelf:'center',fontSize:12,lineHeight:15,paddingHorizontal:10,paddingVertical:5,borderRadius:8,overflow:'hidden'},
  // "Ask them to send a request": a chip floating on the wallpaper just above the message box.
  ask:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:6,marginLeft:4,paddingHorizontal:12,minHeight:34,borderRadius:17,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  askText:{fontSize:14,lineHeight:18,fontWeight:'600'},
  inputRow:{flexDirection:'row',alignItems:'flex-end',gap:6},
  // The box holds the text, then the paperclip and camera at its right edge (they stay at the bottom as the text grows).
  inputPill:{flex:1,flexDirection:'row',alignItems:'flex-end',borderRadius:24,minHeight:48,paddingLeft:16,paddingRight:4,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  pillButton:{width:40,height:48,alignItems:'center',justifyContent:'center'},
  caption:{marginTop:5},
  // A quote card reaches 3 points from its bubble's edges, as photos do.
  quoteBubble:{width:QUOTE_CARD_WIDTH+6,paddingHorizontal:3,paddingTop:3},
  mediaFoot:{height:16},
  // Reaches the bubble's edges with the bubble's own padding, so the time inside it sits in the same corner as in any other bubble.
  mediaText:{marginHorizontal:-9,paddingHorizontal:9,marginBottom:-6,paddingBottom:6},
  input:{flex:1,minHeight:48,fontSize:16,lineHeight:21,maxHeight:126,paddingTop:Platform.OS==='ios'?13:10,paddingBottom:Platform.OS==='ios'?13:10,includeFontPadding:false,textAlignVertical:'center'},
  send:{width:48,height:48,borderRadius:24,overflow:'hidden'},
  sendFace:{flex:1,alignItems:'center',justifyContent:'center'},
  menu:{width:40,height:44,alignItems:'center',justifyContent:'center',borderRadius:20},
  // The blocked and read-only notes: a card floating on the wallpaper where the message box would be.
  card:{gap:8,paddingHorizontal:14,paddingVertical:12,marginHorizontal:4,borderRadius:16,boxShadow:'0px 1px 1px 0px rgba(0,0,0,0.08)'},
  cardTitle:{flex:1,fontSize:16,lineHeight:22,fontWeight:'600'},
  cardBody:{fontSize:14,lineHeight:19},
  readOnly:{flexDirection:'row',alignItems:'center'},
  viewer:{flex:1,backgroundColor:'#171518F5',alignItems:'center',justifyContent:'center',gap:20},
  viewerAvatar:{width:240,height:240,borderRadius:120,alignItems:'center',justifyContent:'center',overflow:'hidden'},
  viewerInitial:{color:'#FFFFFF',fontSize:96,fontWeight:'700'},
  viewerName:{fontSize:22,fontWeight:'700',color:'#FFFFFF'},
});
