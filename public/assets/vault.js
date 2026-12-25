// Your messages on every device you sign in on. Each readable message is locked here, in the browser, and only then saved to your account.
// Your password makes two separate halves: one proves who you are and goes to the server, the other opens the vault and never leaves.
const te = new TextEncoder(), td = new TextDecoder(), ROUNDS = 600_000;
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const url64 = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const aes = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function lock(key, bytes, about) { const iv = random(12), out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(about) }, key, bytes)), all = new Uint8Array(12 + out.length); all.set(iv); all.set(out, 12); return b64(all); }
async function unlock(key, text, about) { const all = un64(text); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: te.encode(about) }, key, all.subarray(12))); }

/** { auth: what the server gets instead of the password, key: opens the vault } */
export async function splitPassword(username, password) {
  const base = await crypto.subtle.importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('converune-password-v1:' + username.trim().toLowerCase()), iterations: ROUNDS }, base, 512));
  return { auth: 'd1:' + url64(bits.subarray(0, 32)), key: await aes(bits.slice(32)) };
}
const recoveryKey = async (code) => aes(await crypto.subtle.digest('SHA-256', te.encode('converune-recovery-v1:' + code.toLowerCase().replace(/[^0-9a-f]/g, ''))));

const KEEP = new Set(['m', 'edit', 'react']);
export class Vault {
  /** `store` is this device's encrypted-message store, `api` the usual request function. */
  constructor({ api, store, userId }) { Object.assign(this, { api, store, userId, key: null, id: null, queue: new Map(), timer: 0 }); }
  about(id) { return `converune-vault-v1:${this.userId}:${id}`; }
  async _use(id, raw, save = true) { this.id = id; this.raw = raw; this.key = await aes(raw); if (save) await this.store.set('vault', { id, raw }); }
  /** Opens with what this device remembers. False means it needs the password once. */
  async resume() { const v = await this.store.get('vault'); if (!v) return false; const { vault } = await this.api('GET', '/me/vault'); if (vault?.id !== v.id) { await this.store.del('vault'); return false; } await this._use(v.id, v.raw, false); return true; }
  async _create(wraps, replace) { const raw = random(32), id = crypto.randomUUID(), sealed = {}; for (const [k, key] of Object.entries(wraps)) sealed[k] = await lock(key, raw, this.about(id)); await this.api('PUT', '/me/vault', { id, wraps: sealed, ...(replace ? { replace } : {}) }); await this._use(id, raw); }
  /** `keys`: { password?: CryptoKey, recovery?: code }. Opens the vault with whichever fits, or makes one. */
  async open(keys) {
    const mine = { ...(keys.password ? { password: keys.password } : {}), ...(keys.recovery ? { recovery: await recoveryKey(keys.recovery) } : {}) };
    for (let i = 0; i < 2; i++) {
      const { vault } = await this.api('GET', '/me/vault');
      if (vault) {
        for (const k of Object.keys(mine)) if (vault.wraps[k]) try { await this._use(vault.id, await unlock(mine[k], vault.wraps[k], this.about(vault.id))); return true; } catch { /* locked with another password */ }
        return false;
      }
      try { await this._create(mine); return true; } catch (e) { if (e.status !== 409) throw e; } // another device just made it
    }
    return false;
  }
  /** After choosing a new password or recovery code: the same vault, locked with it as well. */
  async relock(keys) {
    if (!this.raw) return; const wraps = {};
    if (keys.password) wraps.password = await lock(keys.password, this.raw, this.about(this.id)); if (keys.recovery) wraps.recovery = await lock(await recoveryKey(keys.recovery), this.raw, this.about(this.id));
    await this.api('PUT', '/me/vault', { id: this.id, wraps });
  }
  /** For a code shown on this screen and scanned by your other device: it travels in the part of a link that is never sent to a server. */
  share() { return this.raw ? this.id + '.' + url64(this.raw) : ''; }
  async accept(shared) { const [id, raw] = shared.split('.'); await this._use(id, un64(raw.replace(/-/g, '+').replace(/_/g, '/'))); const { vault } = await this.api('GET', '/me/vault'); if (vault?.id !== id) { this.key = this.raw = null; await this.store.del('vault'); } }
  /** A box of its own under the same key, bound to this account and to its name. */
  seal(name, bytes) { return lock(this.key, bytes, this.about(name)); }
  unseal(name, text) { return unlock(this.key, text, this.about(name)); }
  // ---------- messages ----------
  keep(id, payload) { if (!KEEP.has(payload?.t)) return; const { _mine, ...clean } = payload; this.queue.set(id, clean); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush().catch(() => {}), this.queue.size > 100 ? 0 : 700); }
  async flush() {
    if (!this.key || this.busy) return; this.busy = true;
    try {
      while (this.queue.size) {
        const part = [...this.queue].slice(0, 100), items = [];
        for (const [id, p] of part) items.push({ id, data: await lock(this.key, te.encode(JSON.stringify(p)), this.about(id)) });
        await this.api('POST', '/me/vault/items', { id: this.id, items });
        for (const [id, p] of part) if (this.queue.get(id) === p) this.queue.delete(id);
      }
    } finally { this.busy = false; }
  }
  /** Everything this device could already read goes in once. */
  async fill(entries) { const done = 'vaulted:' + this.id; if (!this.key || await this.store.get(done)) return; for (const [k, p] of entries) if (KEEP.has(p?.t)) this.queue.set(k.replace(/^pt:/, ''), p); await this.flush(); if (!this.queue.size) await this.store.set(done, true); }
  /** Reads what this device is missing. Returns how many came back. */
  async fetch(ids, clean) {
    if (!this.key || !ids.length) return 0; let n = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const { items } = await this.api('POST', '/me/vault/fetch', { id: this.id, ids: ids.slice(i, i + 500) });
      for (const x of items) try { const p = clean(JSON.parse(td.decode(await unlock(this.key, x.data, this.about(x.id))))); if (p) { await this.store.set('pt:' + x.id, p, true); n++; } } catch { /* damaged row: leave it unread */ }
    }
    return n;
  }
}
