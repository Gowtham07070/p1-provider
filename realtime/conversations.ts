import { io } from 'socket.io-client';
import { api, accessToken, API_BASE_URL } from '@/services/api';
import { ConversationSocketManager, type LiveHandlers } from './conversation-manager';

const origin=new URL(API_BASE_URL).origin;
const manager=new ConversationSocketManager(
  token=>io(origin,{auth:{token},autoConnect:false,transports:['websocket','polling'],reconnection:true,reconnectionDelay:1000,reconnectionDelayMax:10000}),
  accessToken, async()=>{await api.get('/auth/me');},
);
export const watchConversation=(userId:string,id:string,handler:LiveHandlers,mode:'participant'|'observer'='participant')=>
  manager.watch(userId,id,handler,mode);
export const resumeConversations=()=>manager.resume();
export const pauseConversations=()=>manager.pause();
export const sendTyping=(id:string,active:boolean)=>manager.typingEvent(id,active?'start':'stop');
export const disconnectConversations=()=>manager.disconnect();
