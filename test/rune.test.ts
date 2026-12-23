import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { runeStrokes } from '../public/assets/rune.js';

test('runes are stable, varied, and never one of the shapes hate groups use', () => {
  assert.deepEqual(runeStrokes('Maya '), runeStrokes('maya')); assert.ok(runeStrokes('').strokes.length > 1); assert.ok(runeStrokes('🦉').strokes.length > 1);
  const seen = new Set<string>();
  for (let i = 0; i < 30000; i++) {
    const { strokes, node } = runeStrokes('user' + i), key = (s: number[]) => s.join(), all = strokes.map(key).sort(); seen.add(all.join('|'));
    assert.ok(strokes.some(([a, b, c, d]: number[]) => (a === node[0] && b >= Math.min(b, d) && node[1] >= Math.min(b, d) && node[1] <= Math.max(b, d)) || (c === node[0] && d === node[1])));
    if (strokes.some((s: number[]) => s[0] !== 32 && s[0] === s[2])) continue; // two staves
    const twigs = strokes.filter((s: number[]) => s[0] !== s[2]); assert.ok(twigs.length >= 2);
    for (const [a, b, c, d] of twigs) for (const n of [-12, 0, 12]) assert.ok(!all.includes(key([a, b + n, 64 - c, d + n])), 'a branch has a mirrored twin: user' + i);
    assert.ok(twigs.some(([a, b, c, d]: number[]) => !all.includes(key([a, 64 - b, 64 - c, 64 - d]))), 'looks the same upside down: user' + i);
  }
  assert.ok(seen.size > 500, 'only ' + seen.size + ' different runes');
});
