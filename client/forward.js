import { Device } from 'mediasoup-client';

// Signalling reuses the already authenticated Converune socket.
export function forward(channelId, send, options, hooks) {
  let stopped = false, ready = false, up, down, serial = Promise.resolve();
  const pending = new Map(), sending = new Map(), receiving = new Map(), desired = new Map();
  const device = new Device();
  function rpc(action,params={}) {
    if (stopped) return Promise.reject(Error('Call ended'));
    const request = ++hooks.counter.value;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => {pending.delete(request); reject(Error('Media server timed out'));},15000);
      pending.set(request,msg => {
        clearTimeout(timer); pending.delete(request);
        if (msg.error) reject(Error(msg.error)); else resolve(msg.data);
      });
      send({type:'sfu.request',action,request,channelId,...params});
    });
  }
  async function transport(direction) {
    const data = await rpc('transport',{direction});
    const config = {...data,...options};
    const t = direction === 'send' ? device.createSendTransport(config) : device.createRecvTransport(config);
    t.on('connect',({dtlsParameters},ok,fail) => rpc('connect',{direction,dtlsParameters}).then(ok,fail));
    if (direction === 'send') t.on('produce',({rtpParameters,appData},ok,fail) =>
      rpc('publish',{source:appData.source,rtpParameters}).then(ok,fail));
    t.on('connectionstatechange',state => { if (state === 'failed' && !stopped) hooks.fail(Error('Media transport failed')); });
    return t;
  }
  async function consume(info) {
    const {producerId,source,userId} = info;
    if (receiving.has(producerId) || stopped) return;
    const sub = await down.consume(await rpc('subscribe',{producerId,rtpCapabilities:device.rtpCapabilities}));
    if (stopped) return sub.close();
    const dispose = hooks.receive(userId,source,new MediaStream([sub.track]));
    receiving.set(producerId,{sub,dispose});
    await rpc('resume',{producerId});
  }
  function remove(id) {
    const sub = receiving.get(id);
    if (sub) { sub.dispose(); sub.sub.close(); receiving.delete(id); }
  }
  function queue(fn) {
    serial = serial.then(() => { if (!stopped) return fn(); }).catch(e => { if (!stopped) hooks.warn(e); });
  }
  function set(source,track) {
    if (track) desired.set(source,track); else desired.delete(source);
    if (!ready) return;
    queue(async () => {
      const old = sending.get(source), current = desired.get(source);
      if (old && !current) {
        sending.delete(source); old.close(); await rpc('stop',{source});
      } else if (current && old && old.track !== current) await old.replaceTrack({track:current});
      else if (current && !old) {
        // VP8 camera simulcast lets the router forward a lower layer to constrained receivers.
        const encodings = source === 'camera' ? [
          {scaleResolutionDownBy:2,maxBitrate:220000},
          {scaleResolutionDownBy:1,maxBitrate:1000000}
        ] : undefined;
        const producer = await up.produce({track:current,encodings,stopTracks:false,disableTrackOnPause:false,appData:{source}});
        sending.set(source,producer);
      }
    });
  }
  return {
    async start() {
      await device.load({routerRtpCapabilities:await rpc('init')});
      up = await transport('send'); down = await transport('recv');
      ready = true;
      for (const [source,track] of desired) set(source,track);
      for (const info of await rpc('list')) queue(() => consume(info));
    },
    handle(msg) {
      if (msg.type === 'sfu.response') pending.get(msg.request)?.(msg);
      else if (ready && msg.action === 'added') queue(() => consume(msg));
      else if (msg.action === 'removed') queue(() => remove(msg.producerId));
    },
    set,
    async routes() {
      const routes = [];
      for (const transport of [up,down]) {
        if (!transport || transport.connectionState !== 'connected') continue;
        const stats = await transport.getStats();
        for (const r of stats.values()) if (r.type === 'transport' && r.selectedCandidatePairId) {
          const pair = stats.get(r.selectedCandidatePairId);
          routes.push(stats.get(pair.localCandidateId)?.candidateType ?? 'unknown');
        }
      }
      return routes;
    },
    async stats() {
      const out = [];
      const camera = sending.get('camera');
      if (camera) for (const r of (await camera.getStats()).values()) {
        if (r.type === 'outbound-rtp' && r.kind === 'video') out.push({kind:'outbound-camera',bytes:r.bytesSent,frames:r.framesEncoded});
      }
      for (const {sub} of receiving.values()) for (const r of (await sub.getStats()).values()) {
        if (r.type === 'inbound-rtp') out.push({kind:r.kind,bytes:r.bytesReceived,frames:r.framesDecoded,loss:r.packetsLost});
      }
      return out;
    },
    close() {
      stopped = true;
      for (const answer of pending.values()) answer({error:'Call ended'});
      for (const id of receiving.keys()) remove(id);
      up?.close(); down?.close();
    },
  };
}
