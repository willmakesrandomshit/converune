import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruneManual } from '../src/offsite.ts';

test('hand-made copies older than 14 days go, newer ones and everything else stay', () => {
  const root = mkdtempSync(join(tmpdir(), 'cv-prune-')), data = join(root, 'data'), dir = join(root, 'backups-manual'); mkdirSync(data); assert.deepEqual(pruneManual(data), []); mkdirSync(dir);
  try {
    const file = (n: string, days: number) => { const f = join(dir, n); writeFileSync(f, 'x'); const t = Date.now() / 1000 - days * 86400; utimesSync(f, t, t); };
    file('pre-old-1.db', 15); file('pre-new-2.db', 13); file('notes.txt', 90); file('com.wilbot.converune.plist.1', 90); mkdirSync(join(dir, 'pre-folder.db'));
    assert.deepEqual(pruneManual(data), ['pre-old-1.db']); assert.deepEqual(readdirSync(dir).sort(), ['com.wilbot.converune.plist.1', 'notes.txt', 'pre-folder.db', 'pre-new-2.db']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
