// Converune end-to-end encryption client (DMs and group chats).
// Protocol: MLS (RFC 9420) via the `ts-mls` library. This file contains NO cryptographic primitives of its own:
// it only drives the library, stores state, and applies the identity checks described in docs/adr/0003-e2ee.md.
// The same file runs in the browser (bundled by esbuild) and in the Node tests.
import {
  createCommit, createGroup, defaultCredentialTypes, joinGroup, processMessage, processKeyPackage, getCiphersuiteImpl,
  generateKeyPackage, encode, decode, mlsMessageEncoder, mlsMessageDecoder, protocolVersions, unsafeTestingAuthenticationService,
  wireformats, createApplicationMessage, clientStateEncoder, clientStateDecoder, keyPackageEncoder, keyPackageDecoder,
  privateKeyPackageEncoder, privateKeyPackageDecoder, bytesToBase64, base64ToBytes, zeroOutUint8Array, defaultProposalTypes,
} from 'ts-mls';

export const SUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519';
const te = new TextEncoder(), td = new TextDecoder();
const MAX_TEXT = 4000;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MEDIA_TYPES = [...IMAGE_TYPES, 'audio/webm', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4', 'video/webm', 'video/mp4'];
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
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

export function memoryStore() {
  const m = new Map();
  return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, _map: m };
}

export class E2EE {
  /** @param {{ api: (method: string, path: string, body?: unknown) => Promise<any>, store: ReturnType<typeof memoryStore>, userId: string }} o */
  constructor({ api, store, userId }) { this.api = api; this.store = store; this.userId = userId; this.locks = new Map(); this.gone = new Set(); /* communities we were removed from */ }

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
      if (!packages.length) throw new Error(`${o.username} has not set up encryption yet. They need to open Converune once while signed in.`);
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
      const isComm = w.kind === 'community';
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
      if (td.decode(state.groupContext.groupId) !== w.communityId) throw Error('Welcome belongs to another chat');
      const problem = isComm ? this._checkRoster(state, new Set([...w.roster, ...w.members.map((m) => m.id)])) : this._checkMembers(state, w.members);
      if (problem) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); throw new Error('rejected group: ' + problem); }
      kps.splice(used, 1); await this.store.set('kps', kps);
      if (await this.hasGroup(w.communityId) && Number((await this._load(w.communityId)).groupContext.epoch) >= Number(state.groupContext.epoch)) { await this.api('DELETE', `/e2ee/welcomes/${w.id}`); continue; }
      await this.store.del('broken:'+w.communityId);
      await this._save(w.communityId, state); await this.store.del('pend:' + w.communityId);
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

  // ---------- encrypted communities ----------
  // One MLS group per community. The server orders messages and commits by epoch; every message names its epoch,
  // so a client replays "messages of epoch N, then the commit that ends epoch N" and never needs old keys.
  async createCommunityGroup(cid) {
    const me = await generateKeyPackage({ credential: this._cred(), cipherSuite: this.impl });
    const state = await createGroup({ context: this.ctx, groupId: te.encode(cid), keyPackage: me.publicPackage, privateKeyPackage: me.privatePackage });
    await this._save(cid, state);
    await this.api('POST', `/communities/${cid}/mls/init`, {});
  }

  syncCommunity(cid) { return this._lock(cid, () => this._sync(cid)); }

  async _sync(cid) {
    if (this.gone.has(cid) || !(await this.hasGroup(cid))) return false;
    if (await this.store.get('broken:' + cid)) return false;
    const info = await this.api('GET', `/communities/${cid}/mls`);
    const allowed = new Set([...info.roster, ...info.members.map((m) => m.id), ...info.removed]);
    let progressed = false;
    for (let guard = 0; guard < 5000; guard++) {
      let st = await this._load(cid);
      const epoch = Number(st.groupContext.epoch);
      const cursorKey = `seq:${cid}:${epoch}`;
      let after = (await this.store.get(cursorKey)) ?? 0;
      const log = await this.api('GET', `/communities/${cid}/mls/log?epoch=${epoch}&after=${after}`);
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
        await this.store.set('pt:' + m.id, res); progressed = true;
      }
      if (dirty) await this._save(cid, st);
      // A page can consist entirely of channels hidden from this member.
      after = Math.max(after,log.cursor ?? 0);
      await this.store.set(cursorKey, after);
      if (log.more) continue;
      if (!log.commit) break;
      const pend = await this.store.get('pend:' + cid);
      if (log.commit.authorId === this.userId && pend?.epoch === epoch && (!pend.commit || pend.commit === log.commit.data)) {
        await this.store.set('grp:' + cid, pend.state); await this.store.del('pend:' + cid);
      } else {
        const x = await processMessage({ context: this.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(log.commit.data)) });
        if (x.kind !== 'newState' || uidOf(st.ratchetTree[x.senderLeafIndex*2].leaf) !== log.commit.authorId) throw Error('Unexpected author of community change');
        if (log.commit.deviceChange) this._validateDevices(st,x.newState,log.commit.deviceChange,log.commit.authorId);
        const bad = this._checkRoster(x.newState, allowed);
        if (bad) { await this.store.set('broken:' + cid, bad); throw new Error('rejected a membership change: ' + bad); }
        await this._save(cid, x.newState); x.consumed?.forEach(zeroOutUint8Array);
      }
      progressed = true;
    }
    return progressed;
  }

  /** Any member's device may add people who joined and remove people who left. Others retry on conflict. */
  maintainCommunity(cid) {
    return this._lock(cid, async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (this.gone.has(cid) || !(await this.hasGroup(cid))) return false;
        await this._sync(cid);
        const info = await this.api('GET', `/communities/${cid}/mls`);
        if (!info.ready) return false;
        const st = await this._load(cid), epoch = Number(st.groupContext.epoch);
        const waiting = info.pending.filter((p) => p.id !== this.userId);
        const gone = new Set([...info.removed, ...waiting.map((p) => p.id)]); // a rejoining person's old devices go in the same commit
        const proposals = [];
        st.ratchetTree.forEach((n, i) => { if (n && n.leaf && i % 2 === 0 && gone.has(uidOf(n.leaf)) && uidOf(n.leaf) !== this.userId) proposals.push({ proposalType: defaultProposalTypes.remove, remove: { removed: i / 2 } }); });
        const removedUsers = [...info.removed];
        const devices = [], addedUsers = [];
        for (const p of waiting) {
          const { packages } = await this.api('GET', `/e2ee/users/${encodeURIComponent(p.username)}/keypackages`);
          let ok = 0;
          for (const k of packages) {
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
          await this.api('POST', `/communities/${cid}/mls/commit`, {
            baseEpoch: epoch, commit: bytesToBase64(encode(mlsMessageEncoder, r.commit)),
            welcome: r.welcome ? bytesToBase64(encode(mlsMessageEncoder, r.welcome)) : undefined, devices, addedUsers, removedUsers,
          });
        } catch (e) { await this.store.del('pend:' + cid); if (e.status === 409 || e.status === 400) continue; throw e; }
        await this._sync(cid); // processes our own commit and adopts the new state
        return true;
      }
      return false;
    });
  }

  async sendCommunity(cid, channelId, payload, attachmentIds = []) {
    const clean = sanitizePayload({ ...payload, ch: channelId });
    if (!clean) throw new Error('invalid message');
    const nonce = crypto.randomUUID();
    let last;
    for (let i = 0; i < 6; i++) {
      const { bytes, epoch } = await this._lock(cid, async () => {
        await this._sync(cid);
        const st = await this._load(cid);
        const x = await createApplicationMessage({ context: this.ctx, state: st, message: te.encode(JSON.stringify(clean)) });
        await this._save(cid, x.newState); x.consumed?.forEach(zeroOutUint8Array);
        return { bytes: bytesToBase64(encode(mlsMessageEncoder, x.message)), epoch: Number(st.groupContext.epoch) };
      });
      try {
        const m = await this.api('POST', `/channels/${channelId}/messages`, { ciphertext: bytes, epoch, nonce, attachmentIds });
        await this.store.set('pt:' + m.id, { ...clean, _mine: true });
        return m;
      } catch (e) { last = e; if (e.status === 409) continue; if (e.status && e.status < 500 && e.status !== 429) throw e; await new Promise((r) => setTimeout(r, 400 * 2 ** i)); }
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
      const pending = await this.store.get('dm-pending:'+id);
      if (pending?.commit === log.change.data) {
        await this.store.set('grp:'+id,pending.state);
      } else {
        const x = await processMessage({context:this.ctx,state,message:decode(mlsMessageDecoder,base64ToBytes(log.change.data))});
        const sender = state.ratchetTree[x.senderLeafIndex*2]?.leaf;
        if (!sender || uidOf(sender) !== log.change.author || x.kind !== 'newState' || Number(x.newState.groupContext.epoch) !== epoch+1) throw Error('Invalid DM commit');
        const identities = st => E2EE.leaves(st).map(l => td.decode(l.credential.identity));
        const old = identities(state), next = identities(x.newState);
        const added = next.filter(i => !old.includes(i));
        const account = added[0]?.split('.')[0];
        if (log.change.deviceChange) this._validateDevices(state,x.newState,log.change.deviceChange,log.change.author);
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
        if (!packages.length) throw Error('Open the other device to refresh its encryption setup');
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
      await sync();
    });
  }

  addToDm(id,username,device) {
    return this._lock(id,async () => {
      await this._syncDm(id);
      const state = await this._load(id), epoch = Number(state.groupContext.epoch);
      const {userId,packages} = await this.api('GET',`/e2ee/users/${encodeURIComponent(username)}/keypackages`+(device?'?device='+encodeURIComponent(device):''));
      const p = packages[0];
      if (!p || (device && (device !== p.deviceId || this.userId !== userId))) throw Error('No matching encryption device');
      const msg = decode(mlsMessageDecoder,base64ToBytes(p.keyPackage));
      const ident = userId+'.'+p.deviceId;
      if (td.decode(msg.keyPackage.leafNode.credential.identity) !== ident || E2EE.leaves(state).some(l => td.decode(l.credential.identity) === ident)) throw Error('Invalid or existing device');
      const proposal = await processKeyPackage({context:this.ctx,state,keyPackage:msg.keyPackage});
      const r = await createCommit({context:this.ctx,state,extraProposals:[proposal],ratchetTreeExtension:true});
      const commit = bytesToBase64(encode(mlsMessageEncoder,r.commit));
      await this.store.set('dm-pending:'+id,{commit,state:encode(clientStateEncoder,r.newState)});
      await this.api('POST',`/dms/${id}/changes`,{epoch,device:p.deviceId,commit,welcome:bytesToBase64(encode(mlsMessageEncoder,r.welcome))});
      await this._syncDm(id);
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

  /** Encrypt and send. The ciphertext is created once; only the POST is retried (the server dedupes on nonce). */
  async send(dmId, channelId, payload, attachmentIds = []) {
    const clean = sanitizePayload(payload);
    if (!clean) throw new Error('invalid message');
    const { bytes, nonce, epoch } = await this._lock(dmId, async () => {
      const st = await this._load(dmId);
      const x = await createApplicationMessage({ context: this.ctx, state: st, message: te.encode(JSON.stringify(clean)) });
      await this._save(dmId, x.newState); x.consumed?.forEach(zeroOutUint8Array);
      return { bytes: bytesToBase64(encode(mlsMessageEncoder, x.message)), nonce: crypto.randomUUID(), epoch:Number(st.groupContext.epoch) };
    });
    let last;
    for (let i = 0; i < 5; i++) {
      try {
        const m = await this.api('POST', `/channels/${channelId}/messages`, { ciphertext: bytes, nonce, attachmentIds, epoch });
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
      if (p.t === 'pending') continue;
      if (p.t === 'm') out.set(m.id, { ...m, ciphertext: undefined, content: p.text, replyTo: p.reply ?? null, reactions: [], attachments: (p.files ?? []).map((f) => ({ id: f.id, name: f.name, mime: f.type, size: f.size, key: f.key })), editedAt: null });
      else if (p.t === 'lost' || p.t === 'bad') out.set(m.id, { ...m, ciphertext: undefined, content: p.t === 'lost' ? `🔒 This message can't be read on this device (${p.reason}).` : '🔒 Unreadable message.', replyTo: null, reactions: [], attachments: [], lost: true });
      else if (p.t === 'edit') { const t = out.get(p.target); if (t && t.authorId === m.authorId && !t.lost && !t.deleted) { t.content = p.text; t.editedAt = m.createdAt; } }
      else if (p.t === 'react') {
        const t = out.get(p.target); if (!t || t.deleted) continue;
        let g = t.reactions.find((r) => r.emoji === p.emoji);
        if (p.on) { if (!g) t.reactions.push(g = { emoji: p.emoji, users: [] }); if (!g.users.includes(m.authorId)) g.users.push(m.authorId); }
        else if (g) { g.users = g.users.filter((u) => u !== m.authorId); if (!g.users.length) t.reactions = t.reactions.filter((r) => r !== g); }
      }
    }
    const list = [...out.values()];
    if (!community) return list;
    // collapse runs of unreadable messages (history from before this person joined) into one line
    const res = []; let run = 0;
    for (const m of list) {
      if (m.lost) { if (!run++) res.push(m); else res[res.length - 1].more = run; continue; }
      run = 0; res.push(m);
    }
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
      out.files = p.files.slice(0, 4).filter((f) => f && str(f.id, 64) && str(f.key, 64) && MEDIA_TYPES.includes(f.type)).map((f) => ({ id: f.id, key: f.key, type: f.type, name: String(f.name ?? 'image').slice(0, 80), size: Number(f.size) || 0 }));
    }
    return out;
  }
  if (p.t === 'edit') { const text = str(p.text, MAX_TEXT), target = str(p.target, 64); return text && target ? { t: 'edit', target, text, ...(ch ? { ch } : {}) } : null; }
  if (p.t === 'react') { const target = str(p.target, 64), emoji = str(p.emoji, 16); return target && emoji && typeof p.on === 'boolean' ? { t: 'react', target, emoji, on: p.on, ...(ch ? { ch } : {}) } : null; }
  return null;
}
