import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain browser module
import { tokenize, splitLang } from '../public/assets/highlight.js';

test('code highlighter splits the language tag and labels tokens without losing any text', () => {
  assert.deepEqual(splitLang('js\nconst a = 1'), { lang: 'js', code: 'const a = 1' });
  assert.deepEqual(splitLang('just text here'), { lang: '', code: 'just text here' });
  const code = 'const n = 42; // answer\nfunction f(x) { return "hi" + x }\n<script>alert(1)</script>';
  const toks = tokenize(code, 'js');
  assert.equal(toks.map((t: string[]) => t[1]).join(''), code);
  const kinds = Object.fromEntries(toks.filter((t: string[]) => t[0]).map((t: string[]) => [t[1], t[0]]));
  assert.equal(kinds.const, 'k'); assert.equal(kinds['42'], 'n'); assert.equal(kinds['// answer'], 'c'); assert.equal(kinds['"hi"'], 's'); assert.equal(kinds.f, 'f');
  const py = tokenize('x = 7 // 2  # floor\nprint(x)', 'py');
  assert.ok(py.some((t: string[]) => t[0] === 'c' && t[1] === '# floor')); assert.ok(!py.some((t: string[]) => t[0] === 'c' && t[1].startsWith('//')));
  const sql = tokenize('SELECT id FROM users -- all', 'sql');
  assert.ok(sql.some((t: string[]) => t[0] === 'k' && t[1] === 'SELECT')); assert.ok(sql.some((t: string[]) => t[0] === 'c'));
  // unterminated strings and comments still round-trip
  for (const s of ['"open', '/* never closed', "'a\nb'"]) assert.equal(tokenize(s, 'js').map((t: string[]) => t[1]).join(''), s);
});
