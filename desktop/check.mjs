// Opens the built program against a small local page and checks what that page can see and do. Usage: node check.mjs <program>
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

const program = process.argv[2];
if (!program) { console.error('usage: node check.mjs <program>'); process.exit(2); }

const page = `<!doctype html><title>(3) Converune</title><script>
const say = (what, value) => fetch('/said/' + what + '?v=' + encodeURIComponent(JSON.stringify(value ?? null)));
(async () => {
  await say('desktop', window.__converuneDesktop);
  await say('global', typeof window.__TAURI__);
  let bridge = 'refused';
  try { await window.__TAURI_INTERNALS__.invoke('plugin:window|title', { label: 'main' }); bridge = 'open'; } catch {}
  await say('bridge', bridge);
  location.href = 'data:text/html,left';
  setTimeout(() => say('stayed', true), 1500);
})();
</script>`;

const said = {};
const server = createServer((q, r) => {
  const url = new URL(q.url, 'http://x');
  if (url.pathname.startsWith('/said/')) said[url.pathname.slice(6)] = JSON.parse(url.searchParams.get('v'));
  r.setHeader('content-type', 'text/html'); r.end(url.pathname === '/app' ? page : 'ok');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

const child = spawn(program, { env: { ...process.env, CONVERUNE_URL: `http://127.0.0.1:${server.address().port}/app` }, stdio: 'inherit' });
let failed = null; child.on('error', (e) => { failed = e; });
const until = Date.now() + 60_000;
while (!said.stayed && !failed && child.exitCode === null && Date.now() < until) await new Promise((ok) => setTimeout(ok, 200));

const checks = {
  'the program keeps running': !failed && child.exitCode === null,
  'the page knows it is in the desktop app': !!said.desktop?.version && !!said.desktop?.pttHotkey,
  'the page has no Tauri object': said.global === 'undefined',
  'the page cannot call the program': said.bridge === 'refused',
  'the window does not leave Converune': said.stayed === true,
};
for (const [what, ok] of Object.entries(checks)) console.log(ok ? 'ok  ' : 'FAIL', what);
child.kill(); server.close();
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
