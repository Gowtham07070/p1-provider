import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationSocketManager } from '../realtime/conversation-manager.ts';

class FakeSocket {
  constructor(token,subscribed=true){this.auth={token};this.connected=false;this.listeners=new Map();this.calls=[];this.subscribed=subscribed;this.disconnected=0}
  on(name,handler){if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(handler);return this}
  off(name,handler){this.listeners.get(name)?.delete(handler);return this}
  fire(name,value){this.listeners.get(name)?.forEach(fn=>fn(value))}
  connect(){this.connected=true;this.fire('connect');return this}
  disconnect(){this.disconnected++;if(this.connected){this.connected=false;this.fire('disconnect')}return this}
  emit(event,payload,ack){
    this.calls.push({event,payload});
    if(event==='conversation:subscribe'||event==='conversation:observer:subscribe'){
      ack?.(this.subscribed?{ok:true,data:{conversationId:payload.conversationId}}:
        {ok:false,error:{code:'FORBIDDEN',message:'Conversation not available'}});
    }else if(event==='conversation:sync'){
      ack?.({ok:true,data:{items:[{id:'msg-seq-6',conversationId:payload.conversationId,seq:6,body:'Recovered',senderId:'peer'}],hasMore:false,resetRequired:false}});
    }
    return this;
  }
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
function make(allowed=true){
  const sockets=[];
  let token='token-A',refreshes=0;
  const manager=new ConversationSocketManager(t=>{
    const socket=new FakeSocket(t,allowed);sockets.push(socket);return socket;
  },async()=>token,async()=>{refreshes++;token='token-refreshed'});
  return {manager,sockets,changeToken:t=>{token=t},getRefreshes:()=>refreshes};
}
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('one authenticated socket multiplexes multiple authorized rooms',async()=>{
  const {manager,sockets}=make();
  let first=0,second=0;
  const stopA=manager.watch('account-A',A,{onMessage:()=>first++});
  const stopB=manager.watch('account-A',B,{onMessage:()=>second++});
  await tick();
  assert.equal(sockets.length,1);
  assert.equal(sockets[0].auth.token,'token-A');
  assert.deepEqual(sockets[0].calls.filter(v=>v.event==='conversation:subscribe').map(v=>v.payload.conversationId).sort(),[A,B]);
  sockets[0].fire('conversation:message',{conversationId:A,id:'m1',body:'Hello'});
  assert.equal(first,1);assert.equal(second,0);
  stopA();stopB();
  assert(sockets[0].calls.some(v=>v.event==='conversation:unsubscribe'&&v.payload.conversationId===A));
  assert(sockets[0].disconnected>=1);
});
test('observer subscription uses observer room and does not imply participant messaging',async()=>{
  const {manager,sockets}=make();
  const stop=manager.watch('staff-A',A,{},'observer');
  await tick();
  assert(sockets[0].calls.some(v=>v.event==='conversation:observer:subscribe'));
  manager.typingEvent(A,'start');
  assert(!sockets[0].calls.some(v=>v.event==='typing:start'));
  stop();
});
test('failed authorization revokes access in the UI and does not emit message updates',async()=>{
  const {manager,sockets}=make(false);
  let revoked=0,delivered=0;
  const stop=manager.watch('account-A',A,{onAccessRevoked:()=>revoked++,onMessage:()=>delivered++});
  await tick();
  assert.equal(revoked,1);
  sockets[0].fire('conversation:message',{id:'x',conversationId:B,body:'Wrong room'});
  assert.equal(delivered,0);
  stop();
});
test('reconnect requests authorized sequence sync to recover missed messages',async()=>{
  const {manager,sockets}=make();
  let updates=[],reconciles=0;
  const stop=manager.watch('account-A',A,{
    getLastSeq:()=>5,onMessage:m=>updates.push(m.id),onReconcile:()=>reconciles++,
  });
  await tick();
  assert(sockets[0].calls.some(x=>x.event==='conversation:sync'&&x.payload.afterSeq===5));
  assert(updates.includes('msg-seq-6'));
  const before=reconciles;
  sockets[0].fire('disconnect');
  sockets[0].fire('connect');
  await tick();
  assert(reconciles>before);
  stop();
});
test('background pauses the socket without losing subscribed rooms; foreground resumes',async()=>{
  const {manager,sockets}=make();
  const stop=manager.watch('account-A',A,{onReconcile:()=>undefined});
  await tick();
  manager.pause();
  assert.equal(sockets[0].connected,false);
  await tick();
  assert.equal(sockets.length,1,'Do not reconnect in the background');
  manager.resume();await tick();
  assert.equal(sockets.length,2);
  assert(sockets[1].calls.some(x=>x.event==='conversation:subscribe'));
  stop();
});
test('account switch disconnects old socket and isolates old user messages',async()=>{
  const {manager,sockets}=make();
  let oldUpdates=0,newUpdates=0;
  const old=manager.watch('account-A',A,{onMessage:()=>oldUpdates++});
  await tick();
  const next=manager.watch('account-B',B,{onMessage:()=>newUpdates++});
  await tick();
  assert.equal(sockets.length,2);
  assert(sockets[0].disconnected>=1);
  sockets[0].fire('conversation:message',{conversationId:A,id:'stale'});
  sockets[1].fire('conversation:message',{conversationId:B,id:'fresh'});
  assert.equal(oldUpdates,0);
  assert.equal(newUpdates,1);
  old();next();
});
test('unauthorized session error refreshes JWT before reconnecting',async()=>{
  const {manager,sockets,getRefreshes}=make();
  const stop=manager.watch('account-A',A,{});
  await tick();
  sockets[0].fire('conversation:error',{code:'UNAUTHORIZED',message:'Access token expired'});
  await tick();
  assert.equal(getRefreshes(),1);
  assert.equal(sockets[0].auth.token,'token-refreshed');
  assert(sockets[0].calls.filter(x=>x.event==='conversation:subscribe').length>=2);
  stop();
});
test('typing is emitted only from an authorized joined participant room',async()=>{
  const {manager,sockets}=make();
  const stop=manager.watch('account-A',A,{});
  await tick();
  manager.typingEvent(A,'start');manager.typingEvent(A,'stop');
  manager.typingEvent(B,'start');
  assert.deepEqual(sockets[0].calls.filter(c=>c.event.startsWith('typing:')).map(c=>c.event),['typing:start','typing:stop']);
  stop();
});
