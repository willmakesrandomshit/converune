import {createServer,request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {isIP} from 'node:net';
import type {Duplex} from 'node:stream';
import {clientIp} from './lib.ts';

// Only forward the WebSocket upgrade to one configured origin. The origin retains
// all permissions and presence. Stream backpressure, ping, close and protocol errors
// cross the tunnel unchanged. Never log frames or accept a client-supplied target.
export async function gateway(target:string,port:number,host:string,trustProxy=false) {
  const upstream = new URL(target);
  if (upstream.username || upstream.password || upstream.search || upstream.hash ||
      !(upstream.protocol === 'https:' || (upstream.protocol === 'http:' && ['127.0.0.1','[::1]'].includes(upstream.hostname))))
    throw Error('Use an HTTPS upstream or HTTP on loopback');
  const request = upstream.protocol === 'https:' ? httpsRequest : httpRequest;
  const sockets = new Set<Duplex>();
  const counts = new Map<string,number>();
  const server = createServer((req,res) => {
    res.writeHead(req.url === '/healthz' ? 200 : 404);
    res.end();
  });
  server.on('upgrade',(req,client,first) => {
    const key = req.headers['sec-websocket-key'];
    const ip = clientIp(req,trustProxy);
    if (req.method !== 'GET' || req.url !== upstream.pathname || req.headers.upgrade?.toLowerCase() !== 'websocket' ||
        req.headers['sec-websocket-version'] !== '13' || typeof key !== 'string' || !/^[a-zA-Z0-9+/]{22}==$/.test(key) ||
        !isIP(ip) || (counts.get(ip) ?? 0) >= 30 || sockets.size >= 10000) return client.destroy();
    sockets.add(client);
    counts.set(ip,(counts.get(ip) ?? 0)+1);
    const origin = request(upstream,{agent:false,headers:{
      Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':key,'X-Forwarded-For':ip,
    }});
    let remote:Duplex|undefined;
    const timer = setTimeout(() => client.destroy(),5000);
    client.once('close',() => {
      clearTimeout(timer);
      sockets.delete(client);
      const n = (counts.get(ip) ?? 1)-1;
      if (n) counts.set(ip,n); else counts.delete(ip);
      remote?.destroy(); origin.destroy();
    });
    client.on('error',() => client.destroy());
    origin.on('error',() => client.destroy());
    origin.on('response',res => { res.destroy(); client.destroy(); });
    origin.on('upgrade',(res,socket,head) => {
      remote = socket;
      clearTimeout(timer);
      const accept = res.headers['sec-websocket-accept'];
      if (client.destroyed || res.statusCode !== 101 || !accept) { socket.destroy(); client.destroy(); return; }
      socket.on('error',() => socket.destroy());
      socket.once('close',() => client.destroy());
      client.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
      if (head.length) client.write(head);
      if (first.length) socket.write(first);
      socket.pipe(client); client.pipe(socket);
    });
    origin.end();
  });
  await new Promise<void>((resolve,reject) => { server.once('error',reject); server.listen(port,host,resolve); });
  return {port:(server.address() as {port:number}).port,close() {
    for (const socket of sockets) socket.destroy();
    server.close();
  }};
}

if (import.meta.main) {
  const edge = await gateway(process.env.GATEWAY_UPSTREAM ?? '',Number(process.env.PORT ?? 8081),process.env.HOST ?? '127.0.0.1',process.env.TRUST_PROXY === '1');
  process.send?.({port:edge.port});
  console.log('Converune WebSocket gateway listening on port',edge.port);
  process.on('SIGTERM',() => edge.close());
  process.on('SIGINT',() => edge.close());
}
