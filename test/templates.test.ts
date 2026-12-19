import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, COMMUNITY_TEMPLATES } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('communities can start from a template with categories and channel kinds; unknown templates create nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const u = await reg(base, 'tess');
    const list = await call(base, 'GET', '/community-templates', u.token);
    assert.equal(list.status, 200); assert.deepEqual(list.data.templates.map((t: any) => t.id), COMMUNITY_TEMPLATES.map((t) => t.id));
    for (const tpl of COMMUNITY_TEMPLATES) {
      const r = await call(base, 'POST', '/communities', u.token, { name: tpl.name + ' test', template: tpl.id, encrypted: tpl.id !== 'gaming' });
      assert.equal(r.status, 201, tpl.id);
      const want = tpl.sections.flatMap((s) => s.channels.map(([name, kind]) => `${name}:${kind}`)).sort();
      const got = r.data.channels.map((c: any) => `${c.name}:${c.kind}`).sort();
      assert.deepEqual(got, want, tpl.id);
      const cats = new Set(r.data.channels.map((c: any) => c.categoryId).filter(Boolean));
      assert.equal(cats.size, tpl.sections.filter((s) => s.category).length, tpl.id + ' categories');
    }
    const before = (await call(base, 'GET', '/communities', u.token)).data.communities.length;
    const bad = await call(base, 'POST', '/communities', u.token, { name: 'Nope', template: 'casino' });
    assert.equal(bad.status, 400);
    assert.equal((await call(base, 'GET', '/communities', u.token)).data.communities.length, before, 'no community created for an unknown template');
    const plain = await call(base, 'POST', '/communities', u.token, { name: 'Plain' });
    assert.deepEqual(plain.data.channels.map((c: any) => c.name), ['general']);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
