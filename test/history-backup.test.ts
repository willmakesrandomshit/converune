import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore browser module
import {sealHistory,openHistory} from '../public/assets/history-backup.js';
// @ts-ignore client module
import {sanitizePayload} from '../client/e2ee.js';

test('history backups authenticate their scope and cannot overwrite group state',async () => {
  const entries = [['pt:'+crypto.randomUUID(),{t:'m',text:'saved offline'}]];
  const {file,key} = await sealHistory('alice',entries);
  assert.deepEqual(await openHistory('alice',file,key,sanitizePayload),entries);
  assert.ok(!(await file.text()).includes('saved offline'));
  await assert.rejects(openHistory('bob',file,key,sanitizePayload));
  const corrupted = new Uint8Array(await file.arrayBuffer());
  corrupted[15] ^= 1;
  await assert.rejects(openHistory('alice',new Blob([corrupted]),key,sanitizePayload));
  const bad = await sealHistory('alice',[['grp:device',entries[0][1]]]);
  await assert.rejects(openHistory('alice',bad.file,bad.key,sanitizePayload));
});
