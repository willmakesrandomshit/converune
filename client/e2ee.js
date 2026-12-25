// Converune end-to-end encryption client (DMs and group chats).
// Protocol: MLS (RFC 9420) via the `ts-mls` library. This file contains NO cryptographic primitives of its own:
// it only drives the library, stores state, and applies the identity checks described in docs/adr/0003-e2ee.md.
// The same file runs in the browser (bundled by esbuild) and in the Node tests.
import {
  createCommit, createGroup, defaultCredentialTypes, joinGroup, processMessage, processKeyPackage, getCiphersuiteImpl,
  generateKeyPackage, encode, decode, mlsMessageEncoder, mlsMessageDecoder, protocolVersions, unsafeTestingAuthenticationService,
  wireformats, createApplicationMessage, clientStateEncoder, clientStateDecoder, keyPackageEncoder, keyPackageDecoder,
  createGroupInfoWithExternalPubAndRatchetTree, joinGroupExternal,
  privateKeyPackageEncoder, privateKeyPackageDecoder, bytesToBase64, base64ToBytes, zeroOutUint8Array, defaultProposalTypes,
} from 'ts-mls';

export const SUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519';
const te = new TextEncoder(), td = new TextDecoder();
const MAX_TEXT = 4000;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MEDIA_TYPES = [...IMAGE_TYPES, 'audio/webm', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4', 'video/webm', 'video/mp4'];
/** Documents are only ever saved, never opened inside the app. */
export const DOC_TYPES = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation' };
const DOC_EXT = Object.fromEntries(Object.entries(DOC_TYPES).map(([k, v]) => [v, k]));
export const docType = (name) => { const e = /\.([a-z0-9]+)$/i.exec(String(name))?.[1].toLowerCase(); return e && Object.hasOwn(DOC_TYPES, e) ? DOC_TYPES[e] : null; };
/** The name a document is saved under: no hidden characters, and always the ending that belongs to its type, whatever the sender claims. */
export const docName = (name, type) => { const e = '.' + DOC_EXT[type], n = String(name ?? 'file').replace(/[\p{C}\\/:*?"<>|]+/gu, '_'); return (n.toLowerCase().endsWith(e) ? n.slice(0, -e.length) : n).slice(0, 80 - e.length).trim() + e; };
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
// Edits, reactions (1) and devices passing older messages (2) should not count as unread or send a notification.
const quietly = (p) => p.t === 'm' ? 0 : p.t === 'need' || p.t === 'hist' || p.t === 'key' ? 2 : 1;
const uidOf = (leaf) => td.decode(leaf.credential.identity).split('.')[0];
const concat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };

/** Images are encrypted in the browser with a fresh AES-256-GCM key (WebCrypto); the key travels inside the MLS message. */
export async function encryptFile(bytes) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { blob: concat(iv, ct), key: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', key))) };
}
export async function decryptFile(blob, keyB64) {
  const key = await crypto.subtle.importKey('raw', base64ToBytes(keyB64), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12) }, key, blob.slice(12)));
}

// Keys that wait on the server for somebody to use them have an end date. The library's own choice is two weeks, far too short for people who
// are away for a while; four months is the most it accepts from others. A device renews its keys every month it is used.
const DAY = 86400, lifetime = () => { const t = Math.floor(Date.now() / 1000); return { notBefore: BigInt(t - DAY), notAfter: BigInt(t + 115 * DAY) }; };
const inTime = (kp) => { const l = kp.leafNode.lifetime, t = BigInt(Math.floor(Date.now() / 1000)); return !l || (l.notBefore <= t && l.notAfter > t + 60n); };
const opened = (p) => { const msg = decode(mlsMessageDecoder, base64ToBytes(p.keyPackage)); return msg?.wireformat === wireformats.mls_key_package ? msg.keyPackage : null; };
/** Keys past their date cannot be used to let somebody in. That device lets itself in instead, the next time it is opened. */
const usable = (packages) => packages.filter((p) => { const kp = opened(p); return !kp || inTime(kp); });

export function memoryStore() {
  const m = new Map();
  return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, _map: m };
}

export class E2EE {
  /** @param {{ api: (method: string, path: string, body?: unknown) => Promise<any>, store: ReturnType<typeof memoryStore>, userId: string }} o */
  constructor({ api, store, userId }) { this.api = api; this.store = store; this.userId = userId; this.locks = new Map(); this.gone = new Set(); /* communities we were removed from */ this.rooms = new Set(); /* hidden channels with keys of their own */ this.listed = new Map(); this.onDevice = null; /* called when somebody opens a conversation on a new device */ }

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
    if (st.registered && st.unused >= 10 && st.newest > Date.now() - 30 * DAY * 1000) return;
    const made = [];
    for (let i = 0; i < 25; i++) made.push(await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() }));
    const stored = (await this.store.get('kps')) ?? [];
    for (const k of made) stored.push({ pub: encode(keyPackageEncoder, k.publicPackage), priv: encode(privateKeyPackageEncoder, k.privatePackage) });
    await this.store.set('kps', stored.slice(-150)); // persist private halves BEFORE publishing the public halves
    const wire = made.map((k) => bytesToBase64(encode(mlsMessageEncoder, { keyPackage: k.publicPackage, wireformat: wireformats.mls_key_package, version: protocolVersions.mls10 })));
    await this.api('PUT', `/e2ee/devices/${this.deviceId}/keypackages`, { keyPackages: wire, replace: !(st.newest > Date.now() - 30 * DAY * 1000) }); // older ones that nobody used are not handed out any more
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
    const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() });
    let state = await createGroup({ context: this.ctx, groupId: te.encode(dm.id), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
    const proposals = [], devices = [];
    for (const o of others) {
      const { packages: all, devices: known } = await this.api('GET', `/e2ee/users/${encodeURIComponent(o.username)}/keypackages`), packages = usable(all);
      if (!known) throw new Error(`${o.username} has not set up encryption yet. They need to open Converune once while signed in.`);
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
    // Kept aside until the server accepts it: another tab or device may have finished first, and its keys must not be overwritten.
    const info = await this._info(state), kept = encode(clientStateEncoder, state);
    await this.store.set('setup:' + dm.id, { info, state: kept });
    try { await this.api('POST', `/dms/${dm.id}/mls`, { welcome: r.welcome ? bytesToBase64(encode(mlsMessageEncoder, r.welcome)) : undefined, devices, info }); }
    catch (e) { if (e.status !== 409) throw e; await this.syncWelcomes(); if (!await this.joinSelf(dm.id)) throw e; return; }
    await this.store.set('grp:' + dm.id, kept); await this.store.del('setup:' + dm.id);
  }

  /** Recipients: fetch pending Welcomes for this device and join the groups they invite us to. Returns joined conversation ids. */
  async syncWelcomes() {
    const joined = [], drop = (w) => this.api('DELETE', `${w.room ? '/rooms' : '/e2ee'}/welcomes/${w.id}`), mine = (await this.api('GET', `/e2ee/welcomes?deviceId=${this.deviceId}`)).welcomes, hidden = (await this.api('GET', `/rooms/welcomes?deviceId=${this.deviceId}`)).welcomes;
    for (const w of [...mine, ...hidden.map((x) => ({ ...x, room: true }))]) {
      if (w.room) this.rooms.add(w.communityId);
      const msg = decode(mlsMessageDecoder, base64ToBytes(w.welcome));
      if (!msg || msg.wireformat !== wireformats.mls_welcome) { await drop(w); continue; }
      const kps = (await this.store.get('kps')) ?? [];
      let state = null, used = -1;
      for (let i = 0; i < kps.length && !state; i++) {
        try {
          state = await joinGroup({ context: this.ctx, welcome: msg.welcome, keyPackage: decode(keyPackageDecoder, kps[i].pub), privateKeys: decode(privateKeyPackageDecoder, kps[i].priv) });
          used = i;
        } catch { /* not the key package this Welcome was made for */ }
      }
      if (!state) { await drop(w); continue; }
      if (td.decode(state.groupContext.groupId) !== w.communityId) throw Error('Welcome belongs to another chat');
      const problem = this._checkRoster(state, new Set([...w.roster, ...w.members.map((m) => m.id)]));
      if (problem) { await drop(w); throw new Error('rejected group: ' + problem); }
      kps.splice(used, 1); await this.store.set('kps', kps);
      if (await this.hasGroup(w.communityId) && Number((await this._load(w.communityId)).groupContext.epoch) >= Number(state.groupContext.epoch)) { await drop(w); continue; }
      await this.store.del('broken:'+w.communityId);
      await this._save(w.communityId, state); await this.store.del('pend:' + w.communityId);
      await drop(w);
      if (!w.room) joined.push(w.communityId);
    }
    if (joined.length) await this.replenish().catch(() => {});
    return joined;
  }

  // ---------- a new device lets itself in (MLS external commit) ----------
  // Members keep the group's public half on the server for the current epoch. It holds public keys only, never anything that reads a message.
  // With it a signed-in device adds itself at once, without a second device or another person being online. Everyone else checks that the
  // newcomer belongs to an account that is a member, and the app says that somebody is using a new device.
  async _info(state) {
    const groupInfo = await createGroupInfoWithExternalPubAndRatchetTree(state, [], this.impl);
    return bytesToBase64(encode(mlsMessageEncoder, { groupInfo, wireformat: wireformats.mls_group_info, version: protocolVersions.mls10 }));
  }
  async publishInfo(id) {
    try { const st = await this._load(id); await this.api('PUT', `/e2ee/${id}/info`, { epoch: Number(st.groupContext.epoch), info: await this._info(st) }); return true; }
    catch { return false; } // the next device to open the conversation tries again
  }
  /** Returns true when this device is in the group afterwards. */
  joinSelf(id) { return this._lock(id, () => this._joinSelf(id)); }
  async _joinSelf(id) {
      if (await this.hasGroup(id) && !(await this.store.get('broken:' + id))) return true;
      const adopt = async (state) => { await this.store.set('grp:' + id, state); await this.store.del('joining:' + id); await this.store.del('broken:' + id); return true; };
      for (let attempt = 0; attempt < 4; attempt++) {
        const mine = await this.store.get('joining:' + id); // the answer to an earlier attempt may have been lost on the way
        let got; try { got = await this.api('GET', `${this._door(id)}/info` + (mine ? '?epoch=' + mine.epoch : '')); } catch (e) { if (e.status === 404 || e.status === 403 || e.status === 409) return false; throw e; }
        if (mine) { if (got.commit === mine.commit) return adopt(mine.state); await this.store.del('joining:' + id); }
        if (!got.info) { if (!this.rooms.has(id) && await this._restart(id, got)) return true; await new Promise((r) => setTimeout(r, 150 * 2 ** attempt)); continue; }
        const setup = await this.store.get('setup:' + id); if (setup) { await this.store.del('setup:' + id); if (setup.info === got.info) return adopt(setup.state); }
        const msg = decode(mlsMessageDecoder, base64ToBytes(got.info));
        if (msg?.wireformat !== wireformats.mls_group_info || td.decode(msg.groupInfo.groupContext.groupId) !== id || Number(msg.groupInfo.groupContext.epoch) !== got.epoch) throw new Error('The keys for this conversation do not match it');
        const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() });
        const enter = (resync) => joinGroupExternal({ context: this.ctx, groupInfo: msg.groupInfo, keyPackage: me.publicPackage, privateKeys: me.privatePackage, resync });
        const mineIn = (st) => E2EE.leaves(st).filter((l) => td.decode(l.credential.identity) === this.identity).length;
        let { commit, newState } = await enter(false);
        if (mineIn(newState) > 1) ({ commit, newState } = await enter(true)); // this browser was in the group but lost its keys: replace its old entry
        const bad = this._checkRoster(newState, new Set(got.members));
        if (bad) throw new Error('rejected group: ' + bad);
        if (mineIn(newState) !== 1) throw new Error('This device could not join the conversation');
        const wire = bytesToBase64(encode(mlsMessageEncoder, commit)), state = encode(clientStateEncoder, newState);
        await this.store.set('joining:' + id, { epoch: got.epoch, commit: wire, state });
        try { await this.api('POST', `${this._door(id)}/join`, { epoch: got.epoch, commit: wire, device: this.deviceId, info: await this._info(newState) }); }
        catch (e) { if (e.status === 409) { await new Promise((r) => setTimeout(r, 150 * 2 ** attempt)); continue; } throw e; }
        return adopt(state);
      }
      return false;
  }
  /** Nobody left the public half of the keys and the devices that had them are not here: begin again, for every device each member has. */
  async _restart(id, got) {
    const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() });
    let state = await createGroup({ context: this.ctx, groupId: te.encode(id), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
    while (Number(state.groupContext.epoch) < got.epoch) { const r = await createCommit({ context: this.ctx, state }); state = r.newState; r.consumed?.forEach(zeroOutUint8Array); }
    const proposals = [], devices = [];
    for (const p of got.people ?? []) {
      const { packages } = await this.api('GET', `/e2ee/users/${encodeURIComponent(p.username)}/keypackages`).catch((e) => { if (e.status === 404) return { packages: [] }; throw e; });
      for (const k of usable(packages)) {
        if (k.deviceId === this.deviceId) continue;
        const msg = decode(mlsMessageDecoder, base64ToBytes(k.keyPackage));
        if (msg?.wireformat !== wireformats.mls_key_package || td.decode(msg.keyPackage.leafNode.credential.identity) !== `${p.id}.${k.deviceId}`) continue;
        proposals.push(await processKeyPackage({ context: this.ctx, state, keyPackage: msg.keyPackage })); devices.push(k.deviceId);
      }
    }
    const r = await createCommit({ context: this.ctx, state, extraProposals: proposals, ratchetTreeExtension: true }), info = await this._info(r.newState), kept = encode(clientStateEncoder, r.newState);
    r.consumed?.forEach(zeroOutUint8Array); await this.store.set('setup:' + id, { info, state: kept });
    try { await this.api('POST', `/e2ee/${id}/restart`, { epoch: got.epoch, device: this.deviceId, info, devices, welcome: r.welcome ? bytesToBase64(encode(mlsMessageEncoder, r.welcome)) : undefined }); }
    catch (e) { if (e.status === 409) return false; throw e; } // another device was quicker: join what it made
    await this.store.set('grp:' + id, kept); await this.store.del('setup:' + id); await this.store.del('broken:' + id);
    return true;
  }
  /** Somebody began the keys again: drop ours and take the new ones. */
  async _restarted(id) { await this.store.del('grp:' + id); await this.store.del('pend:' + id); await this.store.del('dm-pending:' + id); await this.syncWelcomes(); if (!await this.hasGroup(id)) await this._joinSelf(id); }
  _validateJoin(before, after, { account, device }, author) {
    const ids = (st) => E2EE.leaves(st).map((l) => td.decode(l.credential.identity)), expected = [...new Set([...ids(before), account + '.' + device])].sort(), next = ids(after).sort();
    if (account !== author || new Set(next).size !== next.length || next.join() !== expected.join()) throw new Error('Unexpected device joined');
    if (account !== this.userId || device !== this.deviceId) this.onDevice?.(account);
  }

  // ---------- older messages for a new device ----------
  // The new device asks inside the encrypted conversation. Your own other devices answer with everything they can read; other people's
  // devices answer only with what they wrote themselves, so nobody can put words in somebody else's mouth.
  async askHistory(id, channelId) {
    if (await this.store.get('asked:' + id)) return;
    await this.send(id, channelId, { t: 'need', device: this.deviceId }, []);
    await this.store.set('asked:' + id, true);
  }
  /** `messages` are this conversation's server rows (id, authorId). Returns true if something was sent. */
  async giveHistory(id, channelId, request, messages, upload) {
    const done = `gave:${id}:${request.device}`; if (request.device === this.deviceId || await this.store.get(done)) return false;
    const entries = [];
    for (const m of messages) {
      if (request.from !== this.userId && m.authorId !== this.userId) continue;
      const p = await this.store.get('pt:' + m.id); if (!p || !['m', 'edit', 'react'].includes(p.t)) continue;
      const { _mine, ...clean } = p; entries.push([m.id, clean]);
    }
    await this.store.set(done, true);
    if (!entries.length) return false;
    const { blob, key } = await encryptFile(te.encode(JSON.stringify(entries)));
    const file = await upload(blob);
    await this.send(id, channelId, { t: 'hist', device: request.device, file, key }, [file]);
    return true;
  }
  async takeHistory(sender, payload, messages, download) {
    if (payload.device !== this.deviceId) return false;
    const done = 'took:' + payload.file; if (await this.store.get(done)) return false;
    const authors = new Map(messages.map((m) => [m.id, m.authorId]));
    const entries = JSON.parse(td.decode(await decryptFile(await download(payload.file), payload.key)));
    let n = 0;
    for (const [mid, value] of Array.isArray(entries) ? entries : []) {
      if (!authors.has(mid) || (sender !== this.userId && authors.get(mid) !== sender)) continue;
      const have = await this.store.get('pt:' + mid), clean = sanitizePayload(value);
      if (!clean || !['m', 'edit', 'react'].includes(clean.t) || (have && have.t !== 'lost')) continue;
      await this.store.set('pt:' + mid, clean); n++;
    }
    await this.store.set(done, true);
    return n > 0;
  }

  // Everyone in the group must be somebody the server says is a member (device credentials are `${userId}.${deviceId}`).
  _checkRoster(state, allowed) {
    for (const l of E2EE.leaves(state)) if (!allowed.has(uidOf(l))) return `unexpected participant ${uidOf(l)}`;
    if (!E2EE.leaves(state).some((l) => td.decode(l.credential.identity) === this.identity)) return 'this device is not in the group';
    return null;
  }

  /** Per-person safety codes for a community: each code covers all of that person's device keys. */
  async memberCodes(gid) {
    const st = await this._load(gid), by = new Map();
    for (const l of E2EE.leaves(st)) { const u = uidOf(l); (by.get(u) ?? by.set(u, []).get(u)).push(td.decode(l.credential.identity) + ':' + hex(l.signaturePublicKey)); }
    const out = new Map();
    for (const [u, parts] of by) {
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(parts.sort().join('|'))));
      out.set(u, hex(h.slice(0, 10)).toUpperCase().match(/.{5}/g).join(' '));
    }
    return out;
  }

  // ---------- papers ----------
  // A paper (a guide or a project of an encrypted rune) is a sealed box on the server. Its key travels as an encrypted message in the channel the paper is in,
  // so exactly the people who can read that channel now get it. Inside the box is what somebody wrote, signed by the device it was written on over the paper,
  // the channel, the version and every word: whoever passes a key on, and the server, can change nothing without readers noticing.
  async _signer() {
    let s = await this.store.get('signer'); if (!s) { const k = await this.impl.signature.keygen(); s = { pub: bytesToBase64(k.publicKey), key: k.signKey }; await this.store.set('signer', s); }
    if (!this.signed) { await this.api('PUT', '/me/signer', { pub: s.pub }); this.signed = true; } return s;
  }
  /** A key that came in a message. The signing key named with it belongs to whoever MLS says sent it, so it is remembered as theirs. */
  async _keepKey(p, from) {
    const at = `pkey:${p.paper}:${p.kid}`, had = (await this.store.get(at)) ?? []; if (!had.includes(p.key) && had.length < 20 && !await this.store.get(at.replace('pkey:', 'pkeyok:'))) await this.store.set(at, [...had, p.key]);
    const pins = (await this.store.get('pins:' + from)) ?? []; if (p.pub && !pins.includes(p.pub)) await this.store.set('pins:' + from, [...pins, p.pub].slice(-40));
  }
  async hasPaperKey(paper, kid) { return !!(await this.store.get(`pkey:${paper}:${kid}`))?.length; }
  /** Seals `data` as version `n`. Without `kid` it gets a new key, which has to be sent with `sharePaperKey` before the paper is stored. */
  async sealPaper({ paper, channel, n, kid, data }) {
    const s = await this._signer(), id = kid ?? crypto.randomUUID(), said = JSON.stringify({ v: 1, paper, channel, n, by: this.userId, data });
    const sig = bytesToBase64(await this.impl.signature.sign(s.key, te.encode('converune paper 1\n' + said))), bytes = te.encode(JSON.stringify({ said, sig, pub: s.pub }));
    let key; if (kid) { key = (await this.store.get(`pkey:${paper}:${kid}`))?.at(-1); if (!key) throw new Error('This device does not have the key'); } else { key = bytesToBase64(crypto.getRandomValues(new Uint8Array(32))); await this._keepKey({ paper, kid: id, key, pub: s.pub }, this.userId); }
    const iv = crypto.getRandomValues(new Uint8Array(12)), k = await crypto.subtle.importKey('raw', base64ToBytes(key), 'AES-GCM', false, ['encrypt']);
    return { body: bytesToBase64(concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes)))), kid: id };
  }
  async sharePaperKey(cid, channel, paper, kid) {
    const key = (await this.store.get(`pkey:${paper}:${kid}`))?.at(-1); if (!key) return false;
    await this.sendCommunity(cid, channel, { t: 'key', paper, kid, key, pub: (await this._signer()).pub }); return true;
  }
  /**
   * Opens what the server sent. `known(uid)` asks the server which signing keys somebody has, for people whose messages this device never got.
   * Null when this device has no key. `sure`: the writer's signing key came to this device in a message of their own.
   */
  async openPaper(p, known) {
    const keys = (await this.store.get(`pkey:${p.id}:${p.kid}`)) ?? []; if (!keys.length) return null; let inner;
    for (const key of [...keys].reverse()) try { inner = JSON.parse(td.decode(await decryptFile(base64ToBytes(p.body), key))); await this.store.set(`pkey:${p.id}:${p.kid}`, [key]); await this.store.set(`pkeyok:${p.id}:${p.kid}`, true); break; } catch { /* somebody sent a wrong key; another may fit */ }
    if (!inner) return null; const said = JSON.parse(inner.said), wrong = (why) => { throw Object.assign(new Error(why), { forged: true }); };
    if (!await this.impl.signature.verify(base64ToBytes(inner.pub), te.encode('converune paper 1\n' + inner.said), base64ToBytes(inner.sig)).catch(() => false)) wrong('The signature on this page is not right');
    if (said.v !== 1 || said.paper !== p.id || said.channel !== p.channelId || said.n !== p.version || said.by !== p.updatedBy.id) wrong('This page is not what the server says it is');
    const sure = said.by === this.userId ? (await this._signer()).pub === inner.pub || (await known(said.by)).includes(inner.pub) : ((await this.store.get('pins:' + said.by)) ?? []).includes(inner.pub);
    if (!sure && !(await known(said.by)).includes(inner.pub)) wrong('Nobody can say who wrote this page');
    const seen = (await this.store.get('pseen:' + p.id)) ?? 0; if (p.version > seen && !p.past) await this.store.set('pseen:' + p.id, p.version);
    return { data: said.data, by: said.by, sure, older: !p.past && p.version < seen };
  }

  // ---------- encrypted communities ----------
  // One MLS group per community. The server orders messages and commits by epoch; every message names its epoch,
  // so a client replays "messages of epoch N, then the commit that ends epoch N" and never needs old keys.
  async createCommunityGroup(cid) {
    const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() });
    const state = await createGroup({ context: this.ctx, groupId: te.encode(cid), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
    await this._save(cid, state);
    await this.api('POST', `/communities/${cid}/mls/init`, {});
    await this.publishInfo(cid);
  }

  /** A rune and its hidden channels that this person may see. */
  async syncCommunity(cid) { const moved = await this._lock(cid, () => this._sync(cid)); return await this._syncRooms(cid) || moved; }

  // ---------- hidden channels ----------
  // A channel that not everybody may see has a group of its own, whose id is the channel's. It works like the group of a rune. The server says which
  // channels these are; once this device has seen that a channel has its own keys, it never writes there with the keys of the whole rune again.
  _door(id) { return this.rooms.has(id) ? `/rooms/${id}` : `/e2ee/${id}`; }
  _at(id) { return this.rooms.has(id) ? `/rooms/${id}` : `/communities/${id}/mls`; }
  /** The group that seals this channel: its own, or the rune's. */
  async sealedBy(cid, channelId) { return (await this.store.get('roomof:' + channelId)) ?? cid; }
  async _note(rooms) { for (const r of rooms) { this.rooms.add(r.id); for (const ch of r.channels) if (await this.store.get('roomof:' + ch) !== r.id) await this.store.set('roomof:' + ch, r.id); } }
  async _syncRooms(cid, maintain = false) {
    let moved = false; const rooms = this.listed.get(cid) ?? []; await this._note(rooms);
    for (const r of rooms) try {
      moved = await this._lock(r.id, async () => {
        const had = await this.hasGroup(r.id); if (!await this._enterRoom(r.id)) return false; let any = !had; const epoch = Number((await this._load(r.id)).groupContext.epoch);
        if (epoch !== r.epoch || (await this.store.get(`seq:${r.id}:${epoch}`) ?? 0) < r.seq) any = await this._sync(r.id) || any;
        if (await this.store.get('broken:' + r.id)) { if (!await this._enterRoom(r.id)) return any; await this._sync(r.id); any = true; } // taken out earlier, and allowed in again since
        if (maintain && (r.removed || r.pending)) any = await this._maintain(r.id) || any; return any;
      }) || moved;
    } catch (e) { console.warn('keys of a hidden channel', e); } // one channel in trouble must not hold up the rest
    return moved;
  }
  /** Gets this device into the group of a hidden channel, or makes the group when nobody has one. */
  async _enterRoom(id) {
    if (await this.hasGroup(id) && !(await this.store.get('broken:' + id))) return true;
    for (let i = 0; i < 4; i++) {
      const r = await this.api('GET', `/rooms/${id}`); if (r.ready && !r.fresh) return this._joinSelf(id);
      const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl, lifetime: lifetime() }), epoch = r.ready ? r.epoch + 1 : 0;
      let state = await createGroup({ context: this.ctx, groupId: te.encode(id), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
      while (Number(state.groupContext.epoch) < epoch) { const x = await createCommit({ context: this.ctx, state }); state = x.newState; x.consumed?.forEach(zeroOutUint8Array); }
      const info = await this._info(state), kept = encode(clientStateEncoder, state); await this.store.set('setup:' + id, { info, state: kept });
      try { await this.api('POST', `/rooms/${id}/init`, { info, epoch }); } catch (e) { if (e.status === 409) continue; throw e; } // somebody else was quicker: use theirs
      await this.store.set('grp:' + id, kept); await this.store.del('setup:' + id); await this.store.del('broken:' + id); return true;
    }
    return false;
  }

  async _sync(cid, todo = false) {
    if (this.gone.has(cid) || !(await this.hasGroup(cid))) return false;
    if (await this.store.get('broken:' + cid)) return false;
    const at = this._at(cid), hidden = this.rooms.has(cid), info = await this.api('GET', at + (todo ? '?todo' : '')); if (!hidden) this.listed.set(cid, info.rooms ?? []);
    const allowed = new Set([...info.roster, ...info.members.map((m) => m.id), ...info.removed]);
    let progressed = false;
    for (let guard = 0; guard < 5000; guard++) {
      let st = await this._load(cid);
      const epoch = Number(st.groupContext.epoch);
      const cursorKey = `seq:${cid}:${epoch}`;
      let after = (await this.store.get(cursorKey)) ?? 0;
      const log = await this.api('GET', `${at}/log?epoch=${epoch}&after=${after}`);
      let dirty = false;
      for (const m of log.messages) {
        after = m.seq;
        if (m.deleted || !m.ciphertext || await this.store.get('pt:' + m.id)) continue;
        let res;
        try {
          const x = await processMessage({ context: this.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(m.ciphertext)) });
          if (x.kind !== 'applicationMessage' || uidOf(st.ratchetTree[x.senderLeafIndex*2].leaf) !== m.authorId) throw Error('Unexpected sender');
          st = x.newState; x.consumed?.forEach(zeroOutUint8Array); dirty = true;
          const p = x.kind === 'newState' ? { t: 'ctl' } : sanitizePayload(JSON.parse(td.decode(x.message)));
          res = p && (p.t === 'ctl' || p.ch === m.channelId) ? p : { t: 'bad' }; // the channel is bound inside the ciphertext
        } catch { res = { t: 'lost', reason: 'it could not be decrypted' }; }
        if (res.t === 'lost' && m.authorId === this.userId) continue;
        await this.store.set('pt:' + m.id, res); progressed = true; if (res.t === 'key') await this._keepKey(res, m.authorId);
      }
      if (dirty) await this._save(cid, st);
      // A page can consist entirely of channels hidden from this member.
      after = Math.max(after,log.cursor ?? 0);
      await this.store.set(cursorKey, after);
      if (log.more) continue;
      if (!log.commit) break;
      if (log.commit.deviceChange?.action === 'restart') { if (!allowed.has(log.commit.authorId)) throw new Error('Unexpected restart'); await this._restarted(cid); return true; }
      const pend = await this.store.get('pend:' + cid);
      if (log.commit.authorId === this.userId && pend?.epoch === epoch && (!pend.commit || pend.commit === log.commit.data)) {
        await this.store.set('grp:' + cid, pend.state); await this.store.del('pend:' + cid);
      } else {
        const x = await processMessage({ context: this.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(log.commit.data)) });
        const self = log.commit.deviceChange?.action === 'join';
        if (x.kind !== 'newState' || (self ? x.senderLeafIndex !== undefined : uidOf(st.ratchetTree[x.senderLeafIndex*2].leaf) !== log.commit.authorId)) throw Error('Unexpected author of community change');
        if (self) this._validateJoin(st,x.newState,log.commit.deviceChange,log.commit.authorId);
        else if (log.commit.deviceChange) this._validateDevices(st,x.newState,log.commit.deviceChange,log.commit.authorId);
        const bad = this._checkRoster(x.newState, allowed);
        if (bad && hidden && bad.startsWith('this device')) { await this.store.set('broken:' + cid, bad); return true; } // taken out: if this person may still see the channel, the device lets itself in again
        if (bad) { await this.store.set('broken:' + cid, bad); throw new Error('rejected a membership change: ' + bad); }
        await this._save(cid, x.newState); x.consumed?.forEach(zeroOutUint8Array);
      }
      progressed = true;
    }
    return progressed;
  }

  /** Any member's device may add people who joined and remove people who left. Others retry on conflict. */
  async maintainCommunity(cid) {
    const did = await this._lock(cid, () => this._maintain(cid)); await this._lock(cid, () => this._sync(cid, true)); return await this._syncRooms(cid, true) || did;
  }
  async _maintain(cid) {
      const hidden = this.rooms.has(cid), at = this._at(cid);
      for (let attempt = 0; attempt < 3; attempt++) {
        if (this.gone.has(cid) || !(await this.hasGroup(cid))) return false;
        await this._sync(cid);
        const info = await this.api('GET', at);
        if (!info.ready) return false;
        const st = await this._load(cid), epoch = Number(st.groupContext.epoch);
        const waiting = info.pending.filter((p) => p.id !== this.userId);
        const gone = new Set([...info.removed, ...waiting.map((p) => p.id)]); // a rejoining person's old devices go in the same commit
        const proposals = [];
        st.ratchetTree.forEach((n, i) => { if (n && n.leaf && i % 2 === 0 && gone.has(uidOf(n.leaf)) && (hidden ? td.decode(n.leaf.credential.identity) !== this.identity : uidOf(n.leaf) !== this.userId)) proposals.push({ proposalType: defaultProposalTypes.remove, remove: { removed: i / 2 } }); });
        const removedUsers = [...info.removed];
        const devices = [], addedUsers = [];
        for (const p of waiting) {
          const { packages } = await this.api('GET', `/e2ee/users/${encodeURIComponent(p.username)}/keypackages`).catch((e) => { if (e.status === 404) return { packages: [] }; throw e; });
          let ok = 0;
          for (const k of usable(packages)) {
            const msg = decode(mlsMessageDecoder, base64ToBytes(k.keyPackage));
            if (!msg || msg.wireformat !== wireformats.mls_key_package) continue;
            if (td.decode(msg.keyPackage.leafNode.credential.identity) !== `${p.id}.${k.deviceId}`) continue;
            proposals.push(await processKeyPackage({ context: this.ctx, state: st, keyPackage: msg.keyPackage })); devices.push(k.deviceId); ok++;
          }
          if (ok) addedUsers.push(p.id); // people who have never opened Converune have no key packages yet; they stay waiting
        }
        if (!addedUsers.length && !removedUsers.length) return false;
        const r = await createCommit({ context: this.ctx, state: st, extraProposals: proposals, ratchetTreeExtension: true });
        await this.store.set('pend:' + cid, { epoch, commit:bytesToBase64(encode(mlsMessageEncoder,r.commit)), state: encode(clientStateEncoder, r.newState) });
        try {
          await this.api('POST', at + '/commit', {
            ...(hidden ? { epoch, info: await this._info(r.newState) } : { baseEpoch: epoch }), commit: bytesToBase64(encode(mlsMessageEncoder, r.commit)),
            welcome: r.welcome ? bytesToBase64(encode(mlsMessageEncoder, r.welcome)) : undefined, devices, addedUsers, removedUsers,
          });
        } catch (e) { await this.store.del('pend:' + cid); if (e.status === 409 || e.status === 400) continue; throw e; }
        await this._sync(cid); // processes our own commit and adopts the new state
        if (!hidden) await this.publishInfo(cid);
        return true;
      }
      return false;
  }

  /** With a `nonce` of its own the caller tries again by itself: the server takes each nonce once, so nothing is ever sent twice. */
  async sendCommunity(cid, channelId, payload, attachmentIds = [], own) {
    const clean = sanitizePayload({ ...payload, ch: channelId });
    if (!clean) throw new Error('invalid message');
    const nonce = own ?? crypto.randomUUID();
    let last;
    for (let i = 0; i < 6; i++) {
      await this._lock(cid, () => this._sync(cid)); const list = this.listed.get(cid) ?? [], room = list.find((r) => r.channels.includes(channelId)), before = await this.store.get('roomof:' + channelId);
      if (before && room?.id !== before && room?.id !== channelId) throw Object.assign(new Error('This hidden channel had keys of its own, and the server now says otherwise. Nothing was sent.'), { status: 400 });
      if (room) await this._note([room]); const gid = room?.id ?? cid;
      const { bytes, epoch } = await this._lock(gid, async () => {
        if (room) { if (!await this._enterRoom(gid)) throw new Error('The keys of this channel are not ready yet. Try again in a moment.'); await this._sync(gid); if (await this.store.get('broken:' + gid) && !await this._enterRoom(gid)) throw new Error('The keys of this channel are being renewed. Try again in a moment.'); if (last?.status === 409) await this._maintain(gid); } // refused: somebody has to be taken out first
        const st = await this._load(gid);
        const x = await createApplicationMessage({ context: this.ctx, state: st, message: te.encode(JSON.stringify(clean)) });
        await this._save(gid, x.newState); x.consumed?.forEach(zeroOutUint8Array);
        return { bytes: bytesToBase64(encode(mlsMessageEncoder, x.message)), epoch: Number(st.groupContext.epoch) };
      });
      try {
        const m = await this.api('POST', `/channels/${channelId}/messages`, { ciphertext: bytes, epoch, nonce, attachmentIds, quiet: quietly(clean), room: room?.id });
        await this.store.set('pt:' + m.id, { ...clean, _mine: true });
        return m;
      } catch (e) { last = e; if (e.status === 409) continue; if (own || (e.status && e.status < 500 && e.status !== 429)) throw e; await new Promise((r) => setTimeout(r, 400 * 2 ** i)); }
    }
    throw last;
  }

  // Membership changes share the send lock. Drain the preceding epoch before adopting
  // an add-only commit. Keep the creator's provisional state for interrupted responses.
  async ensureDmEpoch(id,epoch) {
    if (Number((await this._load(id)).groupContext.epoch) < epoch) await this.syncDm(id);
  }
  syncDm(id) { return this._lock(id, () => this._syncDm(id)); }
  async _syncDm(id) {
    let after = 0;
    for (;;) {
      let state = await this._load(id);
      const epoch = Number(state.groupContext.epoch);
      const log = await this.api('GET', `/dms/${id}/changes?epoch=${epoch}&after=${after}`);
      if (!log.change) {
        if (log.epoch !== epoch) throw Error('Missing DM membership change');
        return;
      }
      for (const m of log.messages) {
        after = m.seq;
        if (await this.store.get('pt:'+m.id)) continue;
        try {
          const x = await processMessage({context:this.ctx,state,message:decode(mlsMessageDecoder,base64ToBytes(m.ciphertext))});
          if (x.kind !== 'applicationMessage' || uidOf(state.ratchetTree[x.senderLeafIndex*2].leaf) !== m.authorId) continue;
          state = x.newState;
          await this.store.set('pt:'+m.id,sanitizePayload(JSON.parse(td.decode(x.message))) ?? {t:'bad'});
        } catch { /* unavailable past ciphertext must not prevent a later commit */ }
      }
      await this._save(id,state);
      if (log.messages.length === 200) continue;
      if (log.change.deviceChange?.action === 'restart') { if (!log.members.some(m => m.id === log.change.author)) throw Error('Unexpected restart'); await this._restarted(id); return; }
      const pending = await this.store.get('dm-pending:'+id);
      if (pending?.commit === log.change.data) {
        await this.store.set('grp:'+id,pending.state);
      } else {
        const x = await processMessage({context:this.ctx,state,message:decode(mlsMessageDecoder,base64ToBytes(log.change.data))});
        const self = log.change.deviceChange?.action === 'join', sender = self ? null : state.ratchetTree[x.senderLeafIndex*2]?.leaf;
        if ((self ? x.senderLeafIndex !== undefined || !log.members.some(m => m.id === log.change.author) : !sender || uidOf(sender) !== log.change.author) || x.kind !== 'newState' || Number(x.newState.groupContext.epoch) !== epoch+1) throw Error('Invalid DM commit');
        const identities = st => E2EE.leaves(st).map(l => td.decode(l.credential.identity));
        const old = identities(state), next = identities(x.newState);
        const added = next.filter(i => !old.includes(i));
        const account = added[0]?.split('.')[0];
        if (self) this._validateJoin(state,x.newState,log.change.deviceChange,log.change.author);
        else if (log.change.deviceChange) this._validateDevices(state,x.newState,log.change.deviceChange,log.change.author);
        else if (added.length !== 1 || next.length !== old.length+1 || old.some(i => !next.includes(i)) ||
          !log.members.some(m => m.id === account) ||
          (account !== log.change.author && (log.kind !== 'group' || log.owner !== log.change.author || old.some(i => i.startsWith(account+'.')))))
          throw Error('Rejected unexpected DM roster change');
        await this._save(id,x.newState);
      }
      await this.store.del('dm-pending:'+id);
      after = 0;
    }
  }

  async linkedDevices(id) {
    const st = await this._load(id);
    return E2EE.leaves(st).filter(l => uidOf(l) === this.userId).map(l => td.decode(l.credential.identity).split('.')[1]);
  }

  _validateDevices(before,after,{account,device,action},author) {
    const identities = st => E2EE.leaves(st).map(l => td.decode(l.credential.identity));
    const old = identities(before), next = identities(after);
    const target = account+'.'+device;
    if (!old.some(i => i.startsWith(account+'.')) || (action !== 'recover' && author !== account) ||
        (action === 'recover' && author === account)) throw Error('Unexpected account in device change');
    const expected = old.filter(i => action === 'recover' ? !i.startsWith(account+'.') : action !== 'remove' || i !== target);
    if (action !== 'remove') expected.push(target);
    if (!next.includes(this.identity) || next.length !== expected.length || new Set(next).size !== next.length ||
      expected.some(i => !next.includes(i)) || !next.some(i => i.startsWith(account+'.'))) throw Error('Unexpected device roster');
  }

  changeDevice(id,community,action,device,username,account=this.userId) {
    return this._lock(id,async () => {
      const sync = () => community ? this._sync(id) : this._syncDm(id);
      await sync();
      const state = await this._load(id), epoch = Number(state.groupContext.epoch);
      const target = account+'.'+device, proposals = [];
      if (target === this.identity) throw Error('Use a different linked device');
      const existing = E2EE.leaves(state).some(l => td.decode(l.credential.identity) === target);
      if (existing !== (action === 'remove')) throw Error('Check the device ID and try again');
      state.ratchetTree.forEach((n,i) => {
        if (!n?.leaf || i%2 || uidOf(n.leaf) !== account) return;
        if (action === 'recover' || (action === 'remove' && td.decode(n.leaf.credential.identity) === target))
          proposals.push({proposalType:defaultProposalTypes.remove,remove:{removed:i/2}});
      });
      if (action !== 'remove') {
        const {packages} = await this.api('GET',`/e2ee/users/${encodeURIComponent(username)}/keypackages?device=${encodeURIComponent(device)}`);
        if (!usable(packages).length) throw Error('Open the other device to refresh its encryption setup');
        const msg = decode(mlsMessageDecoder,base64ToBytes(packages[0].keyPackage));
        if (td.decode(msg.keyPackage.leafNode.credential.identity) !== target) throw Error('Device identity mismatch');
        proposals.push(await processKeyPackage({context:this.ctx,state,keyPackage:msg.keyPackage}));
      }
      const r = await createCommit({context:this.ctx,state,extraProposals:proposals,ratchetTreeExtension:true});
      this._validateDevices(state,r.newState,{account,device,action},this.userId);
      const commit = bytesToBase64(encode(mlsMessageEncoder,r.commit));
      await this.store.set((community?'pend:':'dm-pending:')+id,{epoch,commit,state:encode(clientStateEncoder,r.newState)});
      await this.api('POST',`/e2ee/${id}/devices`,{epoch,commit,action,device,
        welcome:r.welcome ? bytesToBase64(encode(mlsMessageEncoder,r.welcome)) : undefined});
      await sync(); await this.publishInfo(id);
    });
  }

  addToDm(id,username,device) {
    return this._lock(id,async () => {
      await this._syncDm(id);
      const state = await this._load(id), epoch = Number(state.groupContext.epoch);
      const {userId,packages} = await this.api('GET',`/e2ee/users/${encodeURIComponent(username)}/keypackages`+(device?'?device='+encodeURIComponent(device):''));
      const p = usable(packages)[0];
      if (!p && packages.length) throw Error(username + ' has been away for a while. They need to open Converune once before you can add them.');
      if (!p || (device && (device !== p.deviceId || this.userId !== userId))) throw Error('No matching encryption device');
      const msg = decode(mlsMessageDecoder,base64ToBytes(p.keyPackage));
      const ident = userId+'.'+p.deviceId;
      if (td.decode(msg.keyPackage.leafNode.credential.identity) !== ident || E2EE.leaves(state).some(l => td.decode(l.credential.identity) === ident)) throw Error('Invalid or existing device');
      const proposal = await processKeyPackage({context:this.ctx,state,keyPackage:msg.keyPackage});
      const r = await createCommit({context:this.ctx,state,extraProposals:[proposal],ratchetTreeExtension:true});
      const commit = bytesToBase64(encode(mlsMessageEncoder,r.commit));
      await this.store.set('dm-pending:'+id,{commit,state:encode(clientStateEncoder,r.newState)});
      await this.api('POST',`/dms/${id}/changes`,{epoch,device:p.deviceId,commit,welcome:bytesToBase64(encode(mlsMessageEncoder,r.welcome))});
      await this._syncDm(id); await this.publishInfo(id);
    });
  }

  /** Short code both people can compare out of band (any difference means someone is not who they appear to be). */
  async fingerprint(dmId) {
    const st = await this._load(dmId);
    const parts = E2EE.leaves(st).map((l) => td.decode(l.credential.identity) + ':' + [...l.signaturePublicKey].map((b) => b.toString(16).padStart(2, '0')).join('')).sort();
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(parts.join('|'))));
    const hex = [...h.slice(0, 15)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return hex.match(/.{5}/g).join(' ');
  }

  /** Encrypt and send. Retries repeat the same POST (the server dedupes on nonce) unless the group moved on, which means encrypting again. */
  async send(dmId, channelId, payload, attachmentIds = [], own) {
    const clean = sanitizePayload(payload);
    if (!clean) throw new Error('invalid message');
    const nonce = own ?? crypto.randomUUID();
    const seal = () => this._lock(dmId, async () => {
      const st = await this._load(dmId);
      const x = await createApplicationMessage({ context: this.ctx, state: st, message: te.encode(JSON.stringify(clean)) });
      await this._save(dmId, x.newState); x.consumed?.forEach(zeroOutUint8Array);
      return { bytes: bytesToBase64(encode(mlsMessageEncoder, x.message)), epoch: Number(st.groupContext.epoch) };
    });
    let last, sealed = await seal();
    for (let i = 0; i < 6; i++) {
      try {
        const m = await this.api('POST', `/channels/${channelId}/messages`, { ciphertext: sealed.bytes, nonce, attachmentIds, epoch: sealed.epoch, quiet: quietly(clean) });
        await this.store.set('pt:' + m.id, { ...clean, _mine: true });
        return m;
      } catch (e) {
        last = e;
        if (e.status === 409) { await this.syncDm(dmId); sealed = await seal(); continue; } // somebody's new device joined in between: encrypt for it too
        if (own || (e.status && e.status < 500 && e.status !== 429)) throw e; await new Promise((r) => setTimeout(r, 400 * 2 ** i));
      }
    }
    throw last;
  }

  /** Decrypt one server message (in seq order). MLS keys are single-use, so results are cached forever. */
  async decrypt(dmId, m) {
    const hit = await this.store.get('pt:' + m.id);
    if (hit) return hit;
    if (m.deleted || !m.ciphertext) return { t: 'gone' };

    return this._lock(dmId, async () => {
      const again = await this.store.get('pt:' + m.id); if (again) return again;
      let res;
      try {
        const st = await this._load(dmId);
        const x = await processMessage({ context: this.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(m.ciphertext)) });
        if (x.kind !== 'applicationMessage' || uidOf(st.ratchetTree[x.senderLeafIndex*2].leaf) !== m.authorId) throw Error('Unexpected sender');
        await this._save(dmId, x.newState); x.consumed?.forEach(zeroOutUint8Array);
        if (x.kind === 'newState') res = { t: 'ctl' };
        else res = sanitizePayload(JSON.parse(td.decode(x.message))) ?? { t: 'bad' };
      } catch (e) { res = { t: 'lost', reason: 'cannot be decrypted on this device' }; }
      if (res.t === 'lost' && (m.authorId === this.userId || m.epoch > 1)) return (await this.store.get('pt:'+m.id)) ?? res;
      await this.store.set('pt:' + m.id, res);
      return res;
    });
  }

  /** Decrypt everything (in order) and fold edits, reactions and replies into display messages. */
  async view(dmId, rawMessages, { community = false } = {}) {
    const raw = [...rawMessages].sort((a, b) => a.seq - b.seq);
    const cached = this.store.getMany ? await this.store.getMany(raw.map(m => 'pt:'+m.id)) : null;
    const out = new Map();
    for (const m of raw) {
      const fresh = Date.now() - m.createdAt < 30_000;
      let p = cached?.get('pt:'+m.id);
      if (!p && (!community || !cached)) p = community ? await this.store.get('pt:'+m.id) : await this.decrypt(dmId,m);
      // our own just-sent message is cached a moment after the server broadcasts it; do not flash an error meanwhile
      if (!p || (p.t === 'lost' && m.authorId === this.userId && fresh)) p = m.authorId === this.userId && fresh ? { t: 'pending' } : { t: 'lost', reason: m.authorId === this.userId ? 'it was sent from another device' : 'it was sent before you joined' };
      if (m.deleted) { out.set(m.id, { ...m, content: '', ciphertext: undefined, reactions: [], attachments: [], replyTo: null }); continue; }
      if (m.quiet === 2 || ['pending', 'need', 'hist'].includes(p.t)) continue;
      if (p.t === 'm') out.set(m.id, { ...m, ciphertext: undefined, content: p.text, replyTo: p.reply ?? null, reactions: [], attachments: (p.files ?? []).map((f) => ({ id: f.id, name: f.name, mime: f.type, size: f.size, key: f.key, ...(f.w && f.h ? { w: f.w, h: f.h } : {}) })), editedAt: null });
      else if (p.t === 'lost' || p.t === 'bad') out.set(m.id, { ...m, ciphertext: undefined, content: p.t === 'lost' ? `🔒 This message can't be read on this device (${p.reason}).` : '🔒 Unreadable message.', replyTo: null, reactions: [], attachments: [], lost: true });
      else if (p.t === 'edit') { const t = out.get(p.target); if (t && t.authorId === m.authorId && !t.lost && !t.deleted) { t.content = p.text; t.editedAt = m.createdAt; } }
      else if (p.t === 'react') {
        const t = out.get(p.target); if (!t || t.deleted) continue;
        let g = t.reactions.find((r) => r.emoji === p.emoji);
        if (p.on) { if (!g) t.reactions.push(g = { emoji: p.emoji, users: [] }); if (p.super) g.super = true; if (!g.users.includes(m.authorId)) g.users.push(m.authorId); }
        else if (g) { g.users = g.users.filter((u) => u !== m.authorId); if (!g.users.length) t.reactions = t.reactions.filter((r) => r !== g); }
      }
    }
    const list = [...out.values()];
    // collapse runs of unreadable messages (from before this person or device joined) into one line
    const res = []; let run = 0;
    for (const m of list) {
      if (m.lost) { if (!run++) res.push(m); else res[res.length - 1].more = run; continue; }
      run = 0; res.push(m);
    }
    if (!community) { for (const m of res) if (m.lost) { m.more ??= 1; m.content = `🔒 ${m.more === 1 ? 'One older message' : `${m.more} older messages`} from before messages were saved to accounts`; } return res; }
    for (const m of res) if (m.more) m.content = `🔒 ${m.more} earlier messages can't be read on this device (${m.content.includes('before you joined') ? 'sent before you joined' : 'not decryptable here'}).`;
    return res;
  }
}

const str = (v, max) => (typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null);
/** Payloads are untrusted input from other group members: accept only known shapes. */
export function sanitizePayload(p) {
  if (!p || typeof p !== 'object') return null;
  const ch = str(p.ch, 64) ?? undefined;
  if (p.t === 'm') {
    // an attachment-only message carries a placeholder text so every message has text
    const text = str(p.text, MAX_TEXT) ?? (Array.isArray(p.files) && p.files.length ? '\u200b' : null); if (!text) return null;
    const r = p.reply;
    const reply = r && typeof r === 'object' && str(r.id, 64) ? { id: r.id, author: String(r.author ?? '').slice(0, 40), snippet: String(r.snippet ?? '').slice(0, 120) } : undefined;
    const out = { t: 'm', text }; if (reply) out.reply = reply; if (ch) out.ch = ch;
    if (Array.isArray(p.files) && p.files.length) {
      out.files = p.files.slice(0, 4).filter((f) => f && str(f.id, 64) && str(f.key, 64) && (MEDIA_TYPES.includes(f.type) || Object.hasOwn(DOC_EXT, String(f.type)))).map((f) => ({ id: f.id, key: f.key, type: f.type, name: Object.hasOwn(DOC_EXT, f.type) ? docName(f.name, f.type) : String(f.name ?? 'image').slice(0, 80), size: Number(f.size) || 0, ...([f.w, f.h].every((n) => Number.isInteger(n) && n > 0 && n <= 30000) ? { w: f.w, h: f.h } : {}) }));
    }
    return out;
  }
  if (p.t === 'edit') { const text = str(p.text, MAX_TEXT), target = str(p.target, 64); return text && target ? { t: 'edit', target, text, ...(ch ? { ch } : {}) } : null; }
  if (p.t === 'key') { const paper = str(p.paper, 36), kid = str(p.kid, 36), key = str(p.key, 44), pub = str(p.pub, 44); return paper && kid && key?.length === 44 && pub ? { t: 'key', paper, kid, key, pub, ...(ch ? { ch } : {}) } : null; }
  if (p.t === 'need') { const device = str(p.device, 64); return device ? { t: 'need', device, ...(ch ? { ch } : {}) } : null; }
  if (p.t === 'hist') { const device = str(p.device, 64), file = str(p.file, 64), key = str(p.key, 64); return device && file && key ? { t: 'hist', device, file, key, ...(ch ? { ch } : {}) } : null; }
  if (p.t === 'react') { const target = str(p.target, 64), emoji = str(p.emoji, 80); return target && emoji && typeof p.on === 'boolean' ? { t: 'react', target, emoji, on: p.on, ...(p.super === true ? { super: true } : {}), ...(ch ? { ch } : {}) } : null; }
  return null;
}
