// A small bot for an open rune: it answers "!ping", and shows what being refused looks like. Needs Node 22 or newer, nothing to install.
//   CONVERUNE_URL=http://localhost:8080 CONVERUNE_TOKEN=<bot token> CONVERUNE_CHANNEL=<channel id> node examples/bot.mjs
const { CONVERUNE_URL: base, CONVERUNE_TOKEN: token, CONVERUNE_CHANNEL: channel } = process.env;
if (!base || !token || !channel) { console.error('Set CONVERUNE_URL, CONVERUNE_TOKEN and CONVERUNE_CHANNEL.'); process.exit(2); }

async function api(method, path, body) {
  for (;;) {
    const r = await fetch(`${base}/api${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (r.status === 429) { await new Promise((d) => setTimeout(d, 1000 * (Number(r.headers.get('retry-after')) || 5))); continue; } // asked too often: wait, then try again
    if (!r.ok) throw Object.assign(new Error(data.error ?? r.statusText), { status: r.status });
    return data;
  }
}
// The nonce makes a repeated request safe: the server keeps one message for each.
const say = (content, nonce = crypto.randomUUID()) => api('POST', `/channels/${channel}/messages`, { content, nonce });

const me = await api('GET', '/me');
// A bot has only what its roles allow. 403 means "not allowed": tell somebody, and do not try again.
try { await api('PATCH', `/channels/${channel}`, { topic: 'Say !ping' }); console.log('topic set'); }
catch (e) { if (e.status !== 403) throw e; console.log(`not allowed to set the topic: ${e.message}`); }

let retry = 0;
function connect() {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = async ({ data }) => {
    const e = JSON.parse(data);
    if (e.type === 'ready') { retry = 0; console.log(`listening as ${me.user.username}`); }
    if (e.type === 'message.create' && e.message.channelId === channel && e.message.authorId !== me.user.id && e.message.content === '!ping') await say('pong').catch((x) => console.error('could not answer:', x.message));
  };
  ws.onclose = ({ code }) => { if (code === 4401) { console.error('The token no longer works.'); process.exit(1); } setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++)); };
}
connect();
