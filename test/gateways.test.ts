import test from 'node:test';
import assert from 'node:assert/strict';
import {fork,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {createApp} from '../src/server.ts';
import {gateway} from '../src/gateway.ts';
import {reg,call,listen} from './helpers.ts';

test('two independent socket gateways deliver one origin event and enforce revocation',{timeout:20000},async () => {
  await assert.rejects(gateway('http://example.org/ws',0,'127.0.0.1'));
  const app = await createApp({rateLimit:false,trustProxy:true,basePath:'/chat'});
  const base = 'http://127.0.0.1:'+app.port+'/chat';
  const children:ChildProcess[] = [];
  try {
    const ports = await Promise.all([1,2].map(async () => {
      const child = fork(new URL('../src/gateway.ts',import.meta.url),[],{
        env:{...process.env,HOST:'127.0.0.1',PORT:'0',GATEWAY_UPSTREAM:base+'/ws'},execArgv:[],windowsHide:true
      });
      children.push(child);
      const [ready] = await once(child,'message',{signal:AbortSignal.timeout(9000)});
      return ready.port;
    }));
    const owner = await reg(base,'luna'), member = await reg(base,'sol');
    const c = (await call(base,'POST','/communities',owner.token,{name:'Gateway',encrypted:false})).data;
    const invite = (await call(base,'POST','/communities/'+c.id+'/invites',owner.token,{})).data;
    await call(base,'POST','/invites/'+invite.code+'/join',member.token);
    const a = listen(ports[0],owner.token,'/chat/ws'), b = listen(ports[1],member.token,'/chat/ws');
    for (const peer of [a,b]) await peer.waitFor(e => e.type === 'ready');
    const path = '/channels/'+c.channels[0].id+'/messages';
    const msg = await call(base,'POST',path,owner.token,{content:'cross edge'});
    for (const peer of [a,b]) await peer.waitFor(e => e.type === 'message.create' && e.message.id === msg.data.id);
    const closed = once(b.ws,'close');
    await call(base,'POST','/logout',member.token);
    assert.equal((await closed)[0],4401);
    assert.equal(a.events.filter(e => e.type === 'message.create').length,1);
    a.ws.close();
  } finally {
    for (const child of children) child.kill();
    await app.close();
  }
});
