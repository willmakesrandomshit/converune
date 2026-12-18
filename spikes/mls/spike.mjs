import * as M from 'ts-mls';
const { createCommit, createGroup, defaultCredentialTypes, joinGroup, processMessage, processKeyPackage, getCiphersuiteImpl, generateKeyPackage, encode, decode, mlsMessageEncoder, mlsMessageDecoder, protocolVersions, unsafeTestingAuthenticationService, wireformats, createApplicationMessage, defaultProposalTypes } = M;
const impl = await getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519');
const ctx = { cipherSuite: impl, authService: unsafeTestingAuthenticationService };
const te = new TextEncoder(), td = new TextDecoder();
const mk = async (n) => ({ n, kp: await generateKeyPackage({ credential: { credentialType: defaultCredentialTypes.basic, identity: te.encode(n) }, cipherSuite: impl }) });
const [A, B, C] = await Promise.all(['alice', 'bob', 'carol'].map(mk));
const wire = (m) => decode(mlsMessageDecoder, encode(mlsMessageEncoder, m));
const kpMsg = (u) => ({ keyPackage: u.kp.publicPackage, wireformat: wireformats.mls_key_package, version: protocolVersions.mls10 });

let a = await createGroup({ context: ctx, groupId: te.encode('g1'), keyPackage: A.kp.publicPackage, privateKeyPackage: A.kp.privatePackage });
async function add(state, who) {
  const prop = await processKeyPackage({ context: ctx, state, keyPackage: wire(kpMsg(who)).keyPackage });
  const r = await createCommit({ context: ctx, state, extraProposals: [prop] });
  return r;
}
let r = await add(a, B); a = r.newState;
let b = await joinGroup({ context: ctx, welcome: wire(r.welcome).welcome, keyPackage: B.kp.publicPackage, privateKeys: B.kp.privatePackage, ratchetTree: a.ratchetTree });
// carol joins: bob must process alice's commit
r = await add(a, C); a = r.newState;
const commitMsg = wire(r.commit);
b = (await processMessage({ context: ctx, state: b, message: commitMsg })).newState;
let c = await joinGroup({ context: ctx, welcome: wire(r.welcome).welcome, keyPackage: C.kp.publicPackage, privateKeys: C.kp.privatePackage, ratchetTree: a.ratchetTree });

async function say(state, text) { const x = await createApplicationMessage({ context: ctx, state, message: te.encode(text) }); return { state: x.newState, wire: encode(mlsMessageEncoder, x.message) }; }
async function hear(state, wireBytes) { const x = await processMessage({ context: ctx, state, message: decode(mlsMessageDecoder, wireBytes) }); return { state: x.newState, text: x.kind === 'applicationMessage' ? td.decode(x.message) : '(commit)' }; }

let m = await say(a, 'hello all'); a = m.state;
let hb = await hear(b, m.wire); b = hb.state; let hc = await hear(c, m.wire); c = hc.state;
console.log('1. bob heard:', hb.text, '| carol heard:', hc.text);

// remove carol (find her leaf index)
const leaves = a.ratchetTree.map((n, i) => n); 
let carolLeaf; for (let i = 0; i < 3; i++) { try { const n = a.ratchetTree[i * 2]; const id = td.decode(n.leaf.credential.identity); if (id === 'carol') carolLeaf = i; } catch {} }
console.log('carol leaf index:', carolLeaf);
const rm = await createCommit({ context: ctx, state: a, extraProposals: [{ proposalType: defaultProposalTypes.remove, remove: { removed: carolLeaf } }] });
a = rm.newState;
b = (await processMessage({ context: ctx, state: b, message: wire(rm.commit) })).newState;
let carolOldState = c;
let post = await say(a, 'carol must not read this'); a = post.state;
hb = await hear(b, post.wire); console.log('2. after removal bob heard:', hb.text);
try { const x = await hear(carolOldState, post.wire); console.log('2. !! carol decrypted:', x.text); } catch (e) { console.log('2. carol could NOT decrypt post-removal message:', e.constructor.name + ': ' + String(e.message).slice(0, 80)); }
// server only sees opaque bytes
console.log('ciphertext sample (hex, first 24 bytes):', Buffer.from(post.wire.slice(0, 24)).toString('hex'), '| contains plaintext?', Buffer.from(post.wire).includes('carol must'));
