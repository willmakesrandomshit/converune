// A small phone: text boxes leave their labels readable, Jump to keeps short names on one line and offers no keyboard keys, and the Copy button stays off the code.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'The Extraordinarily Long Named Lantern Club', encrypted: false })).data;
  await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: '```\nconst answer = 42;\n```' });
  const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } })).newPage();
  p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs pre .copyCode');

  const covered = await p.evaluate(() => {
    const pre = document.querySelector('#msgs pre')!, text = document.createRange(); text.selectNodeContents(pre.querySelector('code') ?? pre.firstChild!);
    return text.getBoundingClientRect().bottom - pre.querySelector('.copyCode')!.getBoundingClientRect().top;
  });
  assert.ok(covered <= 1, `the Copy button covers the code by ${covered}px`);

  await p.locator('#msgs button.more').last().tap(); await p.locator('dialog[open] button', { hasText: /Edit/ }).tap(); await p.waitForSelector('#dlg textarea'); await p.waitForTimeout(600);
  const gap = await p.evaluate(() => { const t = document.querySelector('#dlg textarea')!, r = document.createRange(); r.selectNodeContents(t.closest('label')!.firstChild!); return t.getBoundingClientRect().top - r.getBoundingClientRect().bottom; });
  assert.ok(gap >= 5, `the text box sits ${gap}px under its label, so its ring covers the words`);
  await p.locator('#dlgCancel').tap(); await p.waitForSelector('#dlg', { state: 'hidden' });

  await p.locator('button', { hasText: /^Jump to$/ }).last().tap(); await p.waitForSelector('#qslist .qsi');
  const lines = await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#qslist .qsi b')!); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; });
  assert.equal(lines, 1, '# general stays on one line');
  const list = await p.locator('#qslist').innerText();
  assert.doesNotMatch(list, /Keyboard shortcuts|[⌘⌥⇧]|Ctrl|Alt \+/, 'a phone has no keys to press');
  console.log('jump to and code blocks on a small phone OK');
} finally { await browser.close(); await app.close(); }
