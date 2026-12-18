// Concord end-to-end encryption client (DMs and group chats).
// Protocol: MLS (RFC 9420) via the `ts-mls` library. This file contains NO cryptographic primitives of its own:
// it only drives the library, stores state, and applies the identity checks described in docs/adr/0003-e2ee.md.
// The same file runs in the browser (bundled by esbuild) and in the Node tests.
import {
  createCommit, createGroup, defaultCredentialTypes, joinGroup, processMessage, processKeyPackage, getCiphersuiteImpl,
  generateKeyPackage, encode, decode, mlsMessageEncoder, mlsMessageDecoder, protocolVersions, unsafeTestingAuthenticationService,
  wireformats, createApplicationMessage, clientStateEncoder, clientStateDecoder, keyPackageEncoder, keyPackageDecoder,
  privateKeyPackageEncoder, privateKeyPackageDecoder, bytesToBase64, base64ToBytes, zeroOutUint8Array,
} from 'ts-mls';

export const SUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519';
const te = new TextEncoder(), td = new TextDecoder();
const MAX_TEXT = 4000;

export function memoryStore() {
  const m = new Map();
  return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, _map: m };
}

export class E2EE {
  /** @param {{ api: (method: string, path: string, body?: unknown) => Promise<any>, store: ReturnType<typeof memoryStore>, userId: string }} o */
  constructor({ api, store, userId }) { this.api = api; this.store = store; this.userId = userId; this.locks = new Map(); }

  async init() {
    this.impl = await getCiphersuiteImpl(SUITE);
    this.ctx = { cipherSuite: this.impl, authService: unsafeTestingAuthenticationService };
    let dev = await this.store.get('device');
    if (!dev) { dev = { id: crypto.randomUUID() }; await this.store.set('device', dev); }
    this.deviceId = dev.id;
    await this.replenish();
    return this;
  }
  get identity() { return `${this.userId}.${this.deviceId}`; }
  _cred() { return { credentialType: defaultCredentialTypes.basic, identity: te.encode(this.identity) }; }

  /** Keep a pool of single-use key packages on the server so others can add this device to groups. */
  async replenish() {
    const st = await this.api('GET', `/e2ee/devices/${this.deviceId}/keypackages`);
    if (st.registered && st.unused >= 10) return;
    const made = [];
    for (let i = 0; i < 25; i++) made.push(await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl }));
    const stored = (await this.store.get('kps')) ?? [];
    for (const k of made) stored.push({ pub: encode(keyPackageEncoder, k.publicPackage), priv: encode(privateKeyPackageEncoder, k.privatePackage) });
    await this.store.set('kps', stored); // persist private halves BEFORE publishing the public halves
    const wire = made.map((k) => bytesToBase64(encode(mlsMessageEncoder, { keyPackage: k.publicPackage, wireformat: wireformats.mls_key_package, version: protocolVersions.mls10 })));
    await this.api('PUT', `/e2ee/devices/${this.deviceId}/keypackages`, { keyPackages: wire });
  }

  _lock(id, fn) {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(id, next.catch(() => {}));
    return next;
  }
  async _load(dmId) {
    const b = await this.store.get('grp:' + dmId);
    if (!b) throw new Error('no encryption state for this conversation on this device');
    const s = decode(clientStateDecoder, b);
    if (!s) throw new Error('corrupt encryption state');
    return s;
  }
  _save(dmId, state) { return this.store.set('grp:' + dmId, encode(clientStateEncoder, state)); }
  async hasGroup(dmId) { return !!(await this.store.get('grp:' + dmId)); }

  static leaves(state) {
    const out = [];
    for (const n of state.ratchetTree) if (n && n.leaf) out.push(n.leaf);
    return out;
  }

  /** Creator: build the MLS group for a freshly created DM/group chat and publish the Welcome. */
  async setupGroup(dm) {
    const others = dm.members.filter((m) => m.id !== this.userId);
    const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl });
    let state = await createGroup({ context: this.ctx, groupId: te.encode(dm.id), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
    const proposals = [], devices = [];
    for (const o of others) {
      const { packages } = await this.api('GET', `/e2ee/users/${encodeURIComponent(o.username)}/keypackages`);
      if (!packages.length) throw new Error(`${o.username} has not set up encryption yet. They need to open Concord once while signed in.`);
      for (const p of packages) {
        const msg = decode(mlsMessageDecoder, base64ToBytes(p.keyPackage));
        if (!msg || msg.wireformat !== wireformats.mls_key_package) throw new Error('malformed key package');
        const ident = td.decode(msg.keyPackage.leafNode.credential.identity);
        if (ident !== `${o.id}.${p.deviceId}`) throw new Error('key package identity does not match the account it was served for');
        proposals.push(await processKeyPackage({ context: this.ctx, state, keyPackage: msg.keyPackage }));
        devices.push(p.deviceId);
      }
    }
    const r = await createCommit({ context: this.ctx, state, extraProposals: proposals, ratchetTreeExtension: true });
    state = r.newState; r.consumed?.forEach(zeroOutUint8Array);
    await this._save(dm.id, state); // persist before telling the server
    await this.api('POST', `/dms/${dm.id}/mls`, { welcome: bytesToBase64(encode(mlsMessageEncoder, r.welcome)), devices });
  }

  /** Recipients: fetch pending Welcomes for this device and join the groups they invite us to. Returns joined conversation ids. */
  async syncWelcomes() {
    const { welcomes } = await this.api('GET', `/e2ee/welcomes?deviceId=${this.deviceId}`);
    const joined = [];
    for (const w of welcomes) {
      if (await this.hasGroup(w.communityId)) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); continue; }
      const msg = decode(mlsMessageDecoder, base64ToBytes(w.welcome));
      if (!msg || msg.wireformat !== wireformats.mls_welcome) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); continue; }
      const kps = (await this.store.get('kps')) ?? [];
      let state = null, used = -1;
      for (let i = 0; i < kps.length && !state; i++) {
        try {
          state = await joinGroup({ context: this.ctx, welcome: msg.welcome, keyPackage: decode(keyPackageDecoder, kps[i].pub), privateKeys: decode(privateKeyPackageDecoder, kps[i].priv) });
          used = i;
        } catch { /* not the key package this Welcome was made for */ }
      }
      if (!state) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); continue; }
      const problem = this._checkMembers(state, w.members);
      if (problem) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); throw new Error('rejected group: ' + problem); }
      kps.splice(used, 1); await this.store.set('kps', kps);
      await this._save(w.communityId, state);
      await this.api('DELETE', `/e2ee/welcomes/${w.id}`);
      joined.push(w.communityId);
    }
    if (joined.length) await this.replenish().catch(() => {});
    return joined;
  }

  // The group must contain exactly the accounts the server says are members (device credentials are `${userId}.${deviceId}`).
  _checkMembers(state, members) {
    const ids = new Set(members.map((m) => m.id));
    const seen = new Set();
    for (const l of E2EE.leaves(state)) {
      const uid = td.decode(l.credential.identity).split('.')[0];
      if (!ids.has(uid)) return `unexpected participant ${uid}`;
      seen.add(uid);
    }
    for (const id of ids) if (!seen.has(id)) return 'a member has no device in the group';
    if (!E2EE.leaves(state).some((l) => td.decode(l.credential.identity) === this.identity)) return 'this device is not in the group';
    return null;
  }

  /** Short code both people can compare out of band (any difference means someone is not who they appear to be). */
  async fingerprint(dmId) {
    const st = await this._load(dmId);
    const parts = E2EE.leaves(st).map((l) => td.decode(l.credential.identity) + ':' + [...l.signaturePublicKey].map((b) => b.toString(16).padStart(2, '0')).join('')).sort();
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(parts.join('|'))));
    const hex = [...h.slice(0, 15)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return hex.match(/.{5}/g).join(' ');
  }

  /** Encrypt and send. The ciphertext is created once; only the POST is retried (the server dedupes on nonce). */
  async send(dmId, channelId, payload) {
    const clean = sanitizePayload(payload);
    if (!clean) throw new Error('invalid message');
    const { bytes, nonce } = await this._lock(dmId, async () => {
      const st = await this._load(dmId);
      const x = await createApplicationMessage({ context: this.ctx, state: st, message: te.encode(JSON.stringify(clean)) });
      await this._save(dmId, x.newState); x.consumed?.forEach(zeroOutUint8Array);
      return { bytes: bytesToBase64(encode(mlsMessageEncoder, x.message)), nonce: crypto.randomUUID() };
    });
    let last;
    for (let i = 0; i < 5; i++) {
      try {
        const m = await this.api('POST', `/channels/${channelId}/messages`, { ciphertext: bytes, nonce });
        await this.store.set('pt:' + m.id, { ...clean, _mine: true });
        return m;
      } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) throw e; await new Promise((r) => setTimeout(r, 400 * 2 ** i)); }
    }
    throw last;
  }

  /** Decrypt one server message (in seq order). MLS keys are single-use, so results are cached forever. */
  async decrypt(dmId, m) {
    const hit = await this.store.get('pt:' + m.id);
    if (hit) return hit;
    if (m.deleted || !m.ciphertext) return { t: 'gone' };
    if (m.authorId === this.userId) return { t: 'lost', reason: 'sent from another device' };
    return this._lock(dmId, async () => {
      const again = await this.store.get('pt:' + m.id); if (again) return again;
      let res;
      try {
        const st = await this._load(dmId);
        const x = await processMessage({ context: this.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(m.ciphertext)) });
        await this._save(dmId, x.newState); x.consumed?.forEach(zeroOutUint8Array);
        if (x.kind === 'newState') res = { t: 'ctl' };
        else res = sanitizePayload(JSON.parse(td.decode(x.message))) ?? { t: 'bad' };
      } catch (e) { res = { t: 'lost', reason: 'cannot be decrypted on this device' }; }
      await this.store.set('pt:' + m.id, res);
      return res;
    });
  }

  /** Decrypt everything (in order) and fold edits, reactions and replies into display messages. */
  async view(dmId, rawMessages) {
    const raw = [...rawMessages].sort((a, b) => a.seq - b.seq);
    const out = new Map();
    for (const m of raw) {
      const p = await this.decrypt(dmId, m);
      if (m.deleted) { out.set(m.id, { ...m, content: '', ciphertext: undefined, reactions: [], attachments: [], replyTo: null }); continue; }
      if (p.t === 'm') out.set(m.id, { ...m, ciphertext: undefined, content: p.text, replyTo: p.reply ?? null, reactions: [], attachments: [], editedAt: null });
      else if (p.t === 'lost' || p.t === 'bad') out.set(m.id, { ...m, ciphertext: undefined, content: p.t === 'lost' ? `🔒 This message can't be read on this device (${p.reason}).` : '🔒 Unreadable message.', replyTo: null, reactions: [], attachments: [], lost: true });
      else if (p.t === 'edit') { const t = out.get(p.target); if (t && t.authorId === m.authorId && !t.lost && !t.deleted) { t.content = p.text; t.editedAt = m.createdAt; } }
      else if (p.t === 'react') {
        const t = out.get(p.target); if (!t || t.deleted) continue;
        let g = t.reactions.find((r) => r.emoji === p.emoji);
        if (p.on) { if (!g) t.reactions.push(g = { emoji: p.emoji, users: [] }); if (!g.users.includes(m.authorId)) g.users.push(m.authorId); }
        else if (g) { g.users = g.users.filter((u) => u !== m.authorId); if (!g.users.length) t.reactions = t.reactions.filter((r) => r !== g); }
      }
    }
    return [...out.values()];
  }
}

const str = (v, max) => (typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null);
/** Payloads are untrusted input from other group members: accept only known shapes. */
export function sanitizePayload(p) {
  if (!p || typeof p !== 'object') return null;
  if (p.t === 'm') {
    const text = str(p.text, MAX_TEXT); if (!text) return null;
    const r = p.reply;
    const reply = r && typeof r === 'object' && str(r.id, 64) ? { id: r.id, author: String(r.author ?? '').slice(0, 40), snippet: String(r.snippet ?? '').slice(0, 120) } : undefined;
    return reply ? { t: 'm', text, reply } : { t: 'm', text };
  }
  if (p.t === 'edit') { const text = str(p.text, MAX_TEXT), target = str(p.target, 64); return text && target ? { t: 'edit', target, text } : null; }
  if (p.t === 'react') { const target = str(p.target, 64), emoji = str(p.emoji, 16); return target && emoji && typeof p.on === 'boolean' ? { t: 'react', target, emoji, on: p.on } : null; }
  return null;
}
