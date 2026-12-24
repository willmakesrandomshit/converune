import test from 'node:test';
import assert from 'node:assert/strict';
import { sniffDoc } from '../src/lib.ts';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const pdf = Buffer.from('%PDF-1.4\nhello');
test('documents are told by their ending and by what is inside', () => {
  assert.equal(sniffDoc(pdf, 'a.PDF'), 'application/pdf'); assert.equal(sniffDoc(Buffer.from('héllo'), 'n.txt'), 'text/plain'); assert.ok(sniffDoc(Buffer.from('PK\x03\x04 word/document.xml'), 'a.docx'));
  for (const [b, n] of [[pdf, 'a.exe'], [pdf, 'a'], [Buffer.from('MZ\x90'), 'a.pdf'], [Buffer.from('MZ\x00'), 'a.txt'], [Buffer.from([0xff, 0xfe, 0x41]), 'a.txt'], [Buffer.from('<script>'), 'a.html'], [Buffer.from('<svg/>'), 'a.svg'], [Buffer.from('PK\x03\x04'), 'a.zip'], [Buffer.from('PK\x03\x04 word/vbaProject.bin'), 'a.docx'], [Buffer.from('PK\x03\x04'), 'a.docm'], [Buffer.alloc(0), 'a.txt'], [pdf, 'a.constructor']] as const) assert.equal(sniffDoc(b, n), null, n);
});
test('a document is saved, never shown, and only by people in the channel', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'mia_m'), x = await reg(base, 'eve_e'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: false })).data, ch = c.channels[0].id;
    const up = (name: string, body: Buffer) => fetch(`${base}/api/channels/${ch}/attachments?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token, 'content-type': 'application/octet-stream' }, body: new Uint8Array(body) });
    const r = await up('Plan für "Übung".pdf', pdf), f: any = await r.json(); assert.equal(r.status, 201, JSON.stringify(f)); assert.deepEqual([f.name, f.mime], ['Plan für _Übung_.pdf', 'application/pdf']); assert.match(((await (await up('n'.repeat(200) + '.pdf', pdf)).json()) as any).name, /^n{76}\.pdf$/);
    assert.equal((await up('run.exe', pdf)).status, 415); assert.equal((await up('page.html', Buffer.from('<script>alert(1)</script>'))).status, 415);
    const got = await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: 'Bearer ' + a.token } }); assert.deepEqual([got.headers.get('content-type'), got.headers.get('content-disposition'), got.headers.get('x-content-type-options')], ['application/octet-stream', 'attachment', 'nosniff']); assert.equal(await got.text(), pdf.toString());
    assert.equal((await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: 'Bearer ' + x.token } })).status, 404);
  } finally { await app.close(); }
});
