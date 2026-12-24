import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { fit, spoken } from '../public/assets/palette.js';
test('finding: the start of a name beats the start of a word, that beats the middle, that beats letters in order', () => {
  const order = (q: string, l: string[]) => l.map((x) => [fit(x, q), x] as const).filter(([s]) => s).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  assert.deepEqual(order('gen', ['oxygen', 'general', 'the-general', 'go-eat-now', 'music']), ['general', 'the-general', 'oxygen', 'go-eat-now']); assert.equal(fit('general', 'general'), 100); assert.equal(fit('a', 'zz'), 0); assert.equal(fit('x', 'q'), 0);
  assert.ok(fit('Café-ecke', 'ecke') >= 60); assert.ok(fit('C++ (help)', '(help') > 0, 'signs are taken as they are'); assert.ok(fit('über uns', 'uns') === 60 && fit('naïve', 've') === 40, 'letters with accents are letters');
});
test('shortcuts are written for people', () => { assert.match(spoken('mod+shift+k'), /(⌘ ⇧ K|Ctrl \+ Shift \+ K)/); assert.equal(spoken(''), 'none'); assert.match(spoken('alt+arrowup'), /↑/); });
