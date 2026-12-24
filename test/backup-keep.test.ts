import test from 'node:test';
import assert from 'node:assert/strict';
import { outdated } from '../src/backup-tools.ts';
const name = (d: string, h: number, m = 0) => `converune-${d}T${String(h).padStart(2, '0')}-${String(m).padStart(2, '0')}-00-000Z.db`;
test('a day with many restarts does not push out the days before it', () => {
  const now = Date.parse('2026-12-24T12:00:00Z'), days = Array.from({ length: 20 }, (_, i) => new Date(now - i * 86400_000).toISOString().slice(0, 10)), files = days.slice(1).flatMap((d) => [name(d, 2), name(d, 20)]).concat(Array.from({ length: 30 }, (_, i) => name(days[0]!, 1, i)), 'notes.txt', 'keep-me.db');
  const gone = new Set(outdated(files, now)), kept = files.filter((f) => !gone.has(f));
  assert.ok(kept.includes('notes.txt') && kept.includes('keep-me.db'), 'only our own backups are ever touched');
  assert.equal(kept.filter((f) => f.includes(days[0]!)).length, 8); assert.ok(kept.includes(name(days[0]!, 1, 29)));
  for (const d of days.slice(1, 14)) assert.deepEqual(kept.filter((f) => f.includes(d)), [name(d, 20)], d);
  assert.equal(kept.filter((f) => days.slice(16).some((d) => f.includes(d))).length, 0, 'nothing older than the privacy policy says');
  assert.deepEqual(outdated([name('2025-01-01', 3)], now), [], 'the only backup there is stays');
});
