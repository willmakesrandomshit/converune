// The examples in examples/ are run as they are, against a real server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createApp } from '../src/server.ts';
import { call, reg, sleep } from './helpers.ts';

for (const [name, command, file] of [['JavaScript', process.execPath, 'examples/bot.mjs'], ['Python', 'python3', 'examples/bot.py']] as const) test(`the ${name} example answers, and says so when it is not allowed to do something`, async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; let out = '', child: ReturnType<typeof spawn> | undefined;
  try {
    const a = await reg(base, 'exa_owner'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Bots', encrypted: false })).data, ch = c.channels[0].id, bot = (await call(base, 'POST', '/bots', a.token, { name: 'pinger' })).data;
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; assert.ok((await call(base, 'POST', `/invites/${code}/join`, bot.token)).status < 300);
    const start = async () => { out = ''; child = spawn(command, [file], { env: { PATH: process.env.PATH, CONVERUNE_URL: base, CONVERUNE_TOKEN: bot.token, CONVERUNE_CHANNEL: ch } }); child.stdout!.on('data', (d) => { out += d; }); child.stderr!.on('data', (d) => { out += d; }); for (let i = 0; i < 100 && !out.includes('listening as pinger'); i++) await sleep(100); assert.match(out, /listening as pinger/, out); };
    await start(); assert.match(out, /not allowed to set the topic: /); await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: '!ping' });
    const answers = async () => (await call(base, 'GET', `/channels/${ch}/messages`, a.token)).data.messages.filter((m: any) => m.content === 'pong').length; for (let i = 0; i < 60 && !await answers(); i++) await sleep(100); assert.equal(await answers(), 1);
    child!.kill(); const role = (await call(base, 'POST', `/communities/${c.id}/roles`, a.token, { name: 'Helpers', perms: ['manage_channels'] })).data.id; assert.ok((await call(base, 'PUT', `/communities/${c.id}/members/${bot.id}/roles`, a.token, { roles: [role] })).status < 300); await start(); assert.match(out, /topic set/);
  } finally { child?.kill(); await app.close(); }
});
