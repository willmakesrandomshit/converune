import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { parseJoin, parseStart, joinText, play, startText } from '../public/assets/game.js';
test('connect four: what is written can be read back, and ordinary messages are not games', () => {
  assert.deepEqual(parseStart(startText()), { versus: null, score: [0, 0], moves: [] });
  assert.deepEqual(parseStart(startText('leo_l', [2, 1], [0, 6, 3])), { versus: 'leo_l', score: [2, 1], moves: [0, 6, 3] });
  assert.deepEqual(parseJoin(joinText([3, 3])), { moves: [3, 3] });
  for (const t of ['🔴 Connect Four is fun', '🔴 Connect Four\n8', '🔴 Connect Four\n1 1\nhi', 'x 🔴 Connect Four', undefined, '🔴 Connect Four\n' + Array(22).fill(1).join(' ')]) assert.equal(parseStart(t), null, String(t));
  assert.equal(parseJoin("🟡 I'm in! hello"), null);
});
test('connect four: turns, wins in every direction, a draw, and moves that cannot be', () => {
  assert.equal(play([], []).turn, 'yellow'); assert.equal(play([], [3]).turn, 'red'); assert.equal(play([5], [3]).turn, 'yellow');
  assert.equal(play([5, 5, 5], [3]).count, 2, 'moves written ahead wait for the other player');
  const up = play([1, 1, 1], [0, 0, 0, 0]); assert.equal(up.winner, 'yellow'); assert.equal(up.turn, null); assert.equal(up.line!.length, 4);
  assert.equal(play([0, 1, 2, 3], [6, 6, 5, 6]).winner, 'red', 'a row');
  assert.equal(play([1, 2, 2, 3, 6], [0, 1, 3, 2, 3, 3]).winner, 'yellow', 'a rising diagonal');
  assert.equal(play([5, 4, 4, 3, 0], [6, 5, 3, 4, 3, 3]).winner, 'yellow', 'a falling diagonal');
  const full = play([0, 0, 0], [0, 0, 0, 0]); assert.equal(full.count, 6, 'a full column takes no more'); assert.equal(full.turn, 'yellow');
  // games played at random: each ends in a win or a full board, and some are draws
  let seed = 7, draws = 0; const roll = () => (seed = seed * 48271 % 2147483647) % 7;
  for (let g = 0; g < 4000; g++) { const own: number[][] = [[], []]; let s = play([], []); while (s.turn) { const c = roll(); if (s.board[c]!.length < 6) { own[s.count % 2]!.push(c); s = play(own[1]!, own[0]!); } } if (!s.winner) { assert.equal(s.count, 42); draws++; } }
  assert.ok(draws > 0);
});
