import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { reading, grade, deviceChange } from '../public/assets/calls.js';
const report = (x: any) => new Map<string, any>([['in', { id: 'in', type: 'inbound-rtp', kind: 'audio', packetsReceived: x.got, packetsLost: x.lost, concealedSamples: x.hid ?? 0, silentConcealedSamples: x.silent ?? 0, totalSamplesReceived: x.all ?? 48000, jitter: x.jitter ?? .01, bytesReceived: 1 }], ['pair', { id: 'pair', type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: x.rtt ?? .05 }], ['out', { id: 'out', type: 'remote-inbound-rtp', kind: 'audio', fractionLost: x.theirs ?? 0 }]]);
test('call quality looks at the last seconds, not at the whole call', () => {
  const r = reading(report({ got: 1100, lost: 500 }), report({ got: 1000, lost: 500 })); assert.equal(r.loss, 0); assert.equal(grade({ ...r, state: 'connected' }).level, 'good');
  const bad = reading(report({ got: 1180, lost: 520 }), report({ got: 1100, lost: 500 })); assert.equal(bad.loss, .2); assert.deepEqual([grade(bad).level, /20%/.test(grade(bad).why)], ['poor', true]);
  assert.equal(reading(report({ got: 5, lost: 0, hid: 48000, silent: 48000, all: 96000 }), report({ got: 0, lost: 0, all: 0 })).guessed, 0, 'silence is not trouble');
});
test('call quality names the side and the reason', () => { assert.match(grade({ theirLoss: .2 }).why, /They lose about 20% of your voice/); assert.match(grade({ rtt: .9 }).why, /0.9 seconds/); assert.equal(grade({ rtt: .4 }).level, 'fair'); assert.equal(grade({ state: 'connecting' }).level, 'fair'); });
test('plugging devices in and out', () => {
  const d = (deviceId: string, groupId: string) => ({ deviceId, groupId }), laptop = [d('default', 'a'), d('mic', 'a')], headset = [d('default', 'b'), d('mic', 'a'), d('head', 'b')];
  assert.equal(deviceChange(laptop, headset, '', 'mic'), 'use', 'the standard device is another one now'); assert.equal(deviceChange(laptop, [...laptop, d('extra', 'c')], '', 'mic'), null, 'something unrelated was plugged in');
  assert.equal(deviceChange(headset, laptop, 'head', 'head'), 'lost'); assert.equal(deviceChange(laptop, headset, 'head', 'mic'), 'use', 'the chosen one is back'); assert.equal(deviceChange(laptop, laptop, 'head', 'mic'), null);
});
