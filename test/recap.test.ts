import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { yearStats, hourName } from '../public/assets/recap.js';

test('your 2026 counts only your own messages from this year', () => {
  const at = (month: number, day: number, hour = 23) => new Date(2026, month, day, hour).getTime();
  const m = (createdAt: number, content: string, extra = {}) => ({ authorId: 'me', createdAt, content, channelId: 'a', attachments: [], ...extra });
  const s = yearStats([
    m(at(11, 1), 'hello there 😂😂 https://example.com/x'), m(at(11, 2), "don't stop 🔥"), m(at(11, 3), 'again', { channelId: 'b', attachments: [{ mime: 'image/png' }] }), m(at(11, 3, 22), '🎨 Guess my drawing\n{}'),
    m(at(11, 9), '😂'), m(new Date(2025, 11, 31).getTime(), 'last year'), m(new Date(2027, 0, 1, 0, 1).getTime(), 'next year'), m(at(5, 1), 'theirs', { authorId: 'them' }), m(at(5, 1), 'gone', { deleted: true }),
  ], 'me');
  assert.deepEqual([s.count, s.words, s.pictures, s.games, s.days, s.streak], [5, 5, 1, 1, 4, 3]);
  assert.deepEqual([s.emoji, s.day, s.hour, s.place], [['😂', 3], [new Date(2026, 11, 3).getTime(), 2], [23, 4], ['a', 4]]);
  assert.equal(yearStats([], 'me').count, 0); assert.equal(hourName(23), 'Night owl');
});
