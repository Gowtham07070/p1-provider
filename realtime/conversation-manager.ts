import type { Socket } from 'socket.io-client';

export type LiveMessage = { id: string; conversationId: string; seq?: number | null; createdAt?: string; [key:string]: unknown };
export type LiveHandlers = {
  onMessage?: (message: LiveMessage) => void;
  onEdited?: (message: LiveMessage) => void;
  onWithdrawn?: (message: LiveMessage) => void;
  onModerated?: (message: LiveMessage) => void;
  onSystem?: (message: LiveMessage) => void;
  onRead?: (event: {conversationId:string;userId:string;lastReadSeq:number}) => void;
  onTyping?: (event: {conversationId:string;userId:string;state:'start'|'stop'}) => void;
  onPresence?: (event: {conversationId:string;userId:string;status:string}) => void;
  /** A quotation with a card in this chat changed (viewed, answered, revised, closed): read the chat's quotes again. It carries no figures. */
  onQuote?: (event: {conversationId:string;quotationId:string}) => void;
  onStatus?: (status: 'online'|'offline'|'connecting') => void;
  onReconcile?: () => void;
  onAccessRevoked?: () => void;
  onError?: (message: string) => void;
  getLastSeq?: () => number;
};
type Ack = {ok:boolean;data?:unknown;error?:{code?:string;message?:string}};
type SocketLike = Pick<Socket,'on'|'off'|'emit'|'connect'|'disconnect'|'connected'|'auth'>;
type Room = {mode:'participant'|'observer';handlers:Set<LiveHandlers>};

/** A single account-scoped chat socket per app. Messages remain authoritative on the REST API. */
export class ConversationSocketManager {
  private socket: SocketLike|null=null;
  private rooms=new Map<string,Room>();
  private joined=new Set<string>();
  private userId:string|null=null;
  private generation=0;
  private starting:Promise<void>|null=null;
  private reauth=false;
  private paused=false;
  private readonly createSocket:(token:string)=>SocketLike;
  private readonly accessToken:()=>Promise<string|null>;
  private readonly refreshAccess:()=>Promise<void>;

  constructor(createSocket:(token:string)=>SocketLike, accessToken:()=>Promise<string|null>, refreshAccess:()=>Promise<void>){
    this.createSocket=createSocket;this.accessToken=accessToken;this.refreshAccess=refreshAccess;
  }
  watch(userId:string,conversationId:string,handler:LiveHandlers,mode:'participant'|'observer'='participant'){
    if(!userId||!conversationId)return ()=>undefined;
    if(this.userId&&this.userId!==userId)this.disconnect();
    this.userId=userId;
    const existing=this.rooms.get(conversationId);
    if(existing&&existing.mode!==mode){
      handler.onError?.('This conversation has conflicting access modes. Close and reopen the chat.');
      return ()=>undefined;
    }
    const room=existing??{mode,handlers:new Set<LiveHandlers>()};
    room.handlers.add(handler);this.rooms.set(conversationId,room);
    handler.onStatus?.(this.socket?.connected?'online':'connecting');
    if(this.socket?.connected&&!this.joined.has(conversationId))this.join(conversationId);
    else void this.ensureConnected();
    return ()=>{
      const current=this.rooms.get(conversationId);if(!current)return;
      current.handlers.delete(handler);
      if(!current.handlers.size){
        this.rooms.delete(conversationId);
        if(this.joined.delete(conversationId)&&this.socket?.connected)
          this.socket.emit('conversation:unsubscribe',{conversationId});
      }
      if(!this.rooms.size)this.closeSocket();
    };
  }
  private notify(id:string,fn:(handler:LiveHandlers)=>void){
    this.rooms.get(id)?.handlers.forEach(handler=>fn(handler));
  }
  private broadcast(fn:(handler:LiveHandlers)=>void){
    for(const room of this.rooms.values())room.handlers.forEach(fn);
  }
  private async ensureConnected(){
    if(!this.userId||!this.rooms.size||this.paused||this.socket||this.starting)return;
    const generation=this.generation;
    this.starting=(async()=>{
      const token=await this.accessToken();
      if(generation!==this.generation||!this.userId||!this.rooms.size||!token)return;
      const socket=this.createSocket(token);
      this.socket=socket;
      socket.on('connect',this.handleConnect);
      socket.on('disconnect',this.handleDisconnect);
      socket.on('connect_error',this.handleConnectError);
      socket.on('conversation:message',this.message);
      socket.on('conversation:message:edited',this.edited);
      socket.on('conversation:message:withdrawn',this.withdrawn);
      socket.on('conversation:message:moderated',this.moderated);
      socket.on('conversation:system-event',this.systemEvent);
      socket.on('conversation:read',this.read);
      socket.on('conversation:typing',this.typing);
      socket.on('conversation:presence',this.presence);
      socket.on('conversation:quote',this.quote);
      socket.on('conversation:access-revoked',this.revoked);
      socket.on('conversation:error',this.error);
      socket.connect();
    })().catch(()=>this.broadcast(h=>h.onStatus?.('offline')))
      .finally(()=>{this.starting=null;if(this.rooms.size&&!this.socket&&!this.paused)void this.ensureConnected()});
    await this.starting;
  }
  private handleConnect=()=>{
    this.joined.clear();
    this.broadcast(h=>h.onStatus?.('connecting'));
    for(const id of this.rooms.keys())this.join(id);
  };
  private handleDisconnect=()=>{
    this.joined.clear();
    this.broadcast(h=>h.onStatus?.('offline'));
  };
  private handleConnectError=(err:Error)=>{
    this.broadcast(h=>h.onStatus?.('offline'));
    if(/unauthorized|expired|token/i.test(err.message))void this.renew();
  };
  private error=(value:{code?:string;message?:string})=>{
    if(value?.code==='UNAUTHORIZED')void this.renew();
    else if(value?.message)this.broadcast(h=>h.onError?.(value.message!));
  };
  private async renew(){
    if(this.reauth||!this.userId||!this.rooms.size)return;
    this.reauth=true;const generation=this.generation;
    try{
      await this.refreshAccess();const token=await this.accessToken();
      if(generation===this.generation&&token&&this.socket){
        this.socket.auth={token};
        this.socket.disconnect();this.socket.connect();
      }
    }catch{this.broadcast(h=>h.onStatus?.('offline'))}
    finally{this.reauth=false}
  }
  private join(id:string){
    const room=this.rooms.get(id);
    if(!room||!this.socket?.connected||this.joined.has(id))return;
    this.joined.add(id);
    const generation=this.generation;
    this.socket.emit(room.mode==='observer'?'conversation:observer:subscribe':'conversation:subscribe',
      {conversationId:id},(result:Ack)=>{
        if(generation!==this.generation||!this.rooms.has(id))return;
        if(result?.ok){
          this.notify(id,h=>h.onStatus?.('online'));
          this.notify(id,h=>h.onReconcile?.());
          void this.sync(id);
        }else{
          this.joined.delete(id);
          const code=result?.error?.code??'';
          if(code==='UNAUTHORIZED')void this.renew();
          else if(['FORBIDDEN','NOT_FOUND'].includes(code))this.notify(id,h=>h.onAccessRevoked?.());
          else this.notify(id,h=>h.onError?.(result?.error?.message??'Realtime subscription unavailable. Messages can still be refreshed.'));
        }
      });
  }
  private message=(m:LiveMessage)=>{if(m?.conversationId&&m.id)this.notify(m.conversationId,h=>h.onMessage?.(m))};
  private edited=(m:LiveMessage)=>{if(m?.conversationId&&m.id)this.notify(m.conversationId,h=>h.onEdited?.(m))};
  private withdrawn=(m:LiveMessage)=>{if(m?.conversationId&&m.id)this.notify(m.conversationId,h=>h.onWithdrawn?.(m))};
  private moderated=(m:LiveMessage)=>{if(m?.conversationId&&m.id)this.notify(m.conversationId,h=>h.onModerated?.(m))};
  private systemEvent=(m:LiveMessage)=>{if(m?.conversationId&&m.id)this.notify(m.conversationId,h=>h.onSystem?.(m))};
  private read=(r:{conversationId:string;userId:string;lastReadSeq:number})=>{if(r?.conversationId)this.notify(r.conversationId,h=>h.onRead?.(r))};
  private typing=(r:{conversationId:string;userId:string;state:'start'|'stop'})=>{if(r?.conversationId)this.notify(r.conversationId,h=>h.onTyping?.(r))};
  private presence=(r:{conversationId:string;userId:string;status:string})=>{if(r?.conversationId)this.notify(r.conversationId,h=>h.onPresence?.(r))};
  private quote=(r:{conversationId:string;quotationId:string})=>{if(r?.conversationId&&typeof r.quotationId==='string')this.notify(r.conversationId,h=>h.onQuote?.(r))};
  private revoked=(r:{conversationId:string})=>{
    if(!r?.conversationId)return;
    this.joined.delete(r.conversationId);
    this.notify(r.conversationId,h=>h.onAccessRevoked?.());
  };
  /** Server sync is sequence-based and authorized; REST reconcile handles an absent/invalid sequence. */
  async sync(id:string){
    const room=this.rooms.get(id);
    if(!room||!this.socket?.connected||!this.joined.has(id))return;
    const starting=Math.max(0,...[...room.handlers].map(h=>Math.floor(h.getLastSeq?.()||0)));
    if(starting<=0)return; // A fresh chat is loaded via REST by onReconcile.
    const generation=this.generation;
    let afterSeq=starting;
    for(let page=0;page<5;page++){
      if(generation!==this.generation||!this.joined.has(id)||!this.socket?.connected)return;
      const response=await new Promise<Ack|undefined>(resolve=>{
        const timer=setTimeout(()=>resolve(undefined),8000);
        this.socket?.emit('conversation:sync',{conversationId:id,afterSeq,limit:100},
          (ack:Ack)=>{clearTimeout(timer);resolve(ack)});
      });
      if(!response?.ok){this.notify(id,h=>h.onReconcile?.());return}
      const data=response.data as {items?:LiveMessage[];hasMore?:boolean;resetRequired?:boolean}|undefined;
      if(data?.resetRequired||!Array.isArray(data?.items)){
        this.notify(id,h=>h.onReconcile?.());return;
      }
      for(const item of data.items){
        if(item?.id&&item.conversationId===id&&Number.isSafeInteger(item.seq)&&Number(item.seq)>afterSeq){
          afterSeq=Number(item.seq);this.notify(id,h=>h.onMessage?.(item));
        }
      }
      if(!data.hasMore)return;
      if(!data.items.length)break;
    }
    this.notify(id,h=>h.onReconcile?.());
  }
  typingEvent(conversationId:string,state:'start'|'stop'){
    if(this.joined.has(conversationId)&&this.rooms.get(conversationId)?.mode==='participant'&&this.socket?.connected)
      this.socket.emit(state==='start'?'typing:start':'typing:stop',{conversationId});
  }
  pause(){
    this.paused=true;
    this.closeSocket(); // Keep active screen subscriptions; release background network resources.
  }
  resume(){
    this.paused=false;
    if(this.socket?.connected){
      for(const id of this.rooms.keys()){this.notify(id,h=>h.onReconcile?.());void this.sync(id)}
    }else if(this.socket){
      const socket=this.socket,generation=this.generation;
      void this.accessToken().then(token=>{
        if(token&&generation===this.generation&&this.socket===socket){
          socket.auth={token};socket.connect();
        }
      }).catch(()=>this.broadcast(h=>h.onStatus?.('offline')));
    }else void this.ensureConnected();
  }
  disconnect(){
    this.userId=null;this.paused=false;this.rooms.clear();this.closeSocket();
  }
  private closeSocket(){
    this.generation++;this.joined.clear();
    const socket=this.socket;this.socket=null;
    if(!socket)return;
    socket.off('connect',this.handleConnect);
    socket.off('disconnect',this.handleDisconnect);
    socket.off('connect_error',this.handleConnectError);
    socket.off('conversation:message',this.message);
    socket.off('conversation:message:edited',this.edited);
    socket.off('conversation:message:withdrawn',this.withdrawn);
    socket.off('conversation:message:moderated',this.moderated);
    socket.off('conversation:system-event',this.systemEvent);
    socket.off('conversation:read',this.read);
    socket.off('conversation:typing',this.typing);
    socket.off('conversation:presence',this.presence);
    socket.off('conversation:quote',this.quote);
    socket.off('conversation:access-revoked',this.revoked);
    socket.off('conversation:error',this.error);
    socket.disconnect();
  }
}
