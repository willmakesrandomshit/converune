// One router per active room. All operations use the authenticated voice socket.
// The forwarding worker terminates DTLS-SRTP. This is not end-to-end media encryption.
import { createWorker, type types } from 'mediasoup';

type Endpoint = {
  room: string; user: string; send: (event: unknown) => void; allowed: () => boolean;
  transports: Map<string,types.WebRtcTransport>; producers: Map<string,types.Producer>;
  consumers: Map<string,types.Consumer>; chain: Promise<void>;
};
export interface MediaOptions { stageCap?:number; ip:string; port?:number; announcedAddress?:string }

// A failed worker invalidates every DTLS transport. Require an explicit rejoin
// after recovery so microphones never reopen automatically.
export async function superviseMedia(options:MediaOptions, disconnect:()=>void, start = createForwarder) {
  let closed = false, delay = 500;
  let timer:ReturnType<typeof setTimeout> | undefined;
  let active:Awaited<ReturnType<typeof createForwarder>> | undefined;
  function retry() {
    if (closed) return;
    timer = setTimeout(() => { launch().catch(retry); },delay);
    delay = Math.min(delay*2,30000);
  }
  async function launch() {
    const instance = await start(options);
    if (closed) return instance.close();
    active = instance;
    instance.onDeath(() => {
      if (closed || active !== instance) return;
      active = undefined;
      disconnect();
      retry();
    });
    delay = 500;
  }
  await launch();
  return {
    get current() { return active; },
    close() { closed = true; clearTimeout(timer); active?.close(); active = undefined; }
  };
}

export async function createForwarder(options: MediaOptions) {
  const worker = await createWorker();
  const server = await worker.createWebRtcServer({
    listenInfos: (['udp','tcp'] as const).map(protocol => ({protocol,ip:options.ip,...(options.port === undefined ? {portRange:{min:20000,max:29999}} : {port:options.port}),announcedAddress:options.announcedAddress})),
  }).catch(err => { worker.close(); throw err; });
  const routers = new Map<string, Promise<types.Router>>();
  const clients = new Map<object,Endpoint>();
  const members = (room:string) => [...clients.values()].filter(c => c.room === room);
  function announce(c:Endpoint, event:object) {
    for (const other of members(c.room)) if (c !== other) other.send({type:'sfu.event',channelId:c.room,...event});
  }
  function stop(c:Endpoint,source:string) {
    const producer = c.producers.get(source);
    if (!producer) return;
    c.producers.delete(source);
    producer.close();
    announce(c,{action:'removed',producerId:producer.id});
  }
  function silence(socket:object) {
    const c = clients.get(socket);
    if (c) for (const name of c.producers.keys()) stop(c,name);
  }
  function leave(socket:object) {
    const c = clients.get(socket);
    if (!c) return;
    silence(socket);
    clients.delete(socket);
    for (const transport of c.transports.values()) transport.close();
    if (!members(c.room).length) {
      routers.get(c.room)?.then(r => r.close()).catch(() => {});
      routers.delete(c.room);
    }
  }
  function join(socket:object,room:string,user:string,send:Endpoint['send'],allowed:Endpoint['allowed']) {
    leave(socket);
    clients.set(socket,{room,user,send,allowed,transports:new Map(),producers:new Map(),consumers:new Map(),chain:Promise.resolve()});
  }
  function request(socket:object,packet:any) {
    const c = clients.get(socket);
    if (!c || c.room !== packet.channelId || !Number.isSafeInteger(packet.request)) return;
    const active = () => clients.get(socket) === c;
    const respond = (data:unknown,error?:string) => {
      if (active()) c.send({type:'sfu.response',channelId:c.room,request:packet.request,data,error});
    };
    async function run(peer:Endpoint) {
      if (!active()) return;
      let future = routers.get(peer.room);
      if (!future) {
        future = worker.createRouter({mediaCodecs:[
          {kind:'audio',mimeType:'audio/opus',clockRate:48000,channels:2},
          {kind:'video',mimeType:'video/VP8',clockRate:90000},
        ]});
        routers.set(peer.room,future);
      }
      const router = await future;
      if (!active()) return;
      const {action,direction,source} = packet;
      if (action === 'init') return router.rtpCapabilities;
      if (action === 'list') return members(peer.room).filter(p => p !== peer).flatMap(p =>
        [...p.producers].map(([source,prod]) => ({source,producerId:prod.id,userId:p.user})));
      if (action === 'transport' && ['send','recv'].includes(direction) && !peer.transports.has(direction)) {
        const t = await router.createWebRtcTransport({webRtcServer:server,enableTcp:true,enableUdp:true,preferUdp:true});
        if (!active()) return t.close();
        peer.transports.set(direction,t);
        return {id:t.id,iceParameters:t.iceParameters,iceCandidates:t.iceCandidates,dtlsParameters:t.dtlsParameters};
      }
      if (action === 'connect') {
        const t = peer.transports.get(direction);
        if (!t) throw Error();
        return t.connect({dtlsParameters:packet.dtlsParameters});
      }
      if (action === 'stop') return stop(peer,source);
      if (action === 'publish') {
        const t = peer.transports.get('send');
        if (!t || !peer.allowed() || !['mic','camera','screen','screenAudio'].includes(source) || peer.producers.has(source)) throw Error();
        const kind = ['mic','screenAudio'].includes(source) ? 'audio' : 'video';
        const prod = await t.produce({kind,rtpParameters:packet.rtpParameters});
        if (!active() || !peer.allowed()) { prod.close(); throw Error(); }
        peer.producers.set(source,prod);
        announce(peer,{action:'added',producerId:prod.id,userId:peer.user,source});
        return {id:prod.id};
      }
      if (action === 'subscribe') {
        const t = peer.transports.get('recv');
        const id = packet.producerId;
        const owner = members(peer.room).find(p => p !== peer && [...p.producers.values()].some(prod => prod.id === id));
        if (!owner || !t || peer.consumers.has(id) || !router.canConsume({producerId:id,rtpCapabilities:packet.rtpCapabilities})) throw Error();
        const sub = await t.consume({producerId:id,rtpCapabilities:packet.rtpCapabilities,paused:true});
        if (!active()) return sub.close();
        sub.on('producerclose',() => peer.consumers.delete(id));
        peer.consumers.set(id,sub);
        return {id:sub.id,producerId:id,kind:sub.kind,rtpParameters:sub.rtpParameters};
      }
      if (action === 'resume') return peer.consumers.get(packet.producerId)?.resume();
      throw Error();
    }
    c.chain = c.chain.then(() => run(c)).then(data => respond(data),() => respond(null,'Media request denied or unavailable'));
  }
  return { join, leave, silence, request,
    onDeath(callback:()=>void) {
      // Both a child crash and an explicit worker shutdown close its observer.
      // The supervisor suppresses restart during application shutdown.
      worker.observer.once('close',callback);
      if (worker.closed) callback();
    },
    close:() => worker.close() };
}
