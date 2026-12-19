import test from 'node:test';
import assert from 'node:assert/strict';
import {superviseMedia} from '../src/sfu.ts';

test('worker failure disconnects once and backs off through a failed restart',async () => {
  let fail = () => {}, starts = 0, drops = 0, closes = 0;
  const media = await superviseMedia({ip:'127.0.0.1'},() => drops++,async () => {
    if (++starts === 2) throw Error('still restarting');
    return {onDeath:fn => { fail = fn; },close:() => { closes++; },join(){},leave(){},silence(){},request(){}};
  });
  assert.ok(media.current);
  fail(); fail();
  assert.equal(drops,1);
  assert.equal(media.current,undefined);
  for (let i=0;i<50 && !media.current;i++) await new Promise(r => setTimeout(r,50));
  assert.ok(media.current);
  assert.equal(starts,3);
  media.close(); fail();
  assert.equal(closes,1);
  assert.equal(drops,1);
});
