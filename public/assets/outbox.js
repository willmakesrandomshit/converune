// Messages on their way. One at a time for each channel, so they arrive in the order they were written. Without a connection they wait, and go on
// by themselves the moment there is one. Every message has a nonce the server accepts once, and it is kept with the message until the server has
// answered: also when the page is closed in between, trying again cannot post it twice.
// Kept in this tab's session storage, like drafts: it goes when the tab closes or on sign-out, so nothing from an encrypted chat stays behind.
export const PATIENCE = 10 * 60_000;
const KEPT = ['nonce', 'content', 'poll', 'replyTo', 'reply', 'attachmentIds', 'files', 'chan', 'e2ee', 'dmId', 'cid', 'forwardOf', 'at', 'status', 'error'];

export function createOutbox({ key, send, find, changed, failed, storage = globalThis.sessionStorage, now = Date.now }) {
  const lines = new Map(); let connected = [], ready = false;
  const save = () => { const k = key(); if (!k || !ready) return; try { if (items.size) storage.setItem(k, JSON.stringify([...items.values()].map((p) => Object.fromEntries(KEPT.filter((x) => p[x] !== undefined).map((x) => [x, p[x]]))))); else storage.removeItem(k); } catch { /* full or not allowed: it is still sent, only not after a reload */ } };
  const items = new (class extends Map { set(k, v) { super.set(k, v); save(); return this; } delete(k) { const had = super.delete(k); if (had) save(); return had; } clear() { super.clear(); save(); } })();
  const pause = (ms) => new Promise((go) => { const t = setTimeout(go, ms); connected.push(() => { clearTimeout(t); go(); }); });
  const fail = (p, why) => { p.status = 'failed'; p.error = why; p.waiting = false; save(); changed(); failed?.(p); };
  async function deliver(p) {
    const since = now(); p.waiting = false;
    for (let i = 0; items.has(p.nonce); i++) {
      try { const place = find(p); if (!place) return fail(p, 'you cannot open this conversation any more'); await send(p, place); items.delete(p.nonce); return changed(); }
      catch (e) {
        const passing = e.offline || e.status === 429 || e.status >= 500;
        if (!passing || now() - since > PATIENCE) return fail(p, passing ? 'no connection' : e.status === 404 ? 'you cannot open this conversation any more' : e.message);
        if (e.offline && !p.waiting) { p.waiting = true; changed(); }
        await pause(Math.min(8000, 500 * 2 ** i));
      }
    }
  }
  return {
    items, pause,
    online() { for (const go of connected.splice(0)) go(); },
    /** Resolves once the message arrived or was given up on; never throws. */
    send(p) { p.at ??= now(); p.status = 'pending'; items.set(p.nonce, p); const next = (lines.get(p.chan) ?? Promise.resolve()).then(() => deliver(p)).catch((e) => fail(p, e.message)); lines.set(p.chan, next); return next; },
    discard(p) { items.delete(p.nonce); changed(); },
    unsent: () => [...items.values()].filter((p) => p.status === 'failed'),
    /** After a reload. What was written a moment ago goes on by itself; anything older, or refused before, is shown and waits for a decision. */
    resume() {
      let kept = []; try { kept = JSON.parse(storage.getItem(key()) || '[]'); } catch { /* unreadable: nothing to resume */ } ready = true;
      if (!Array.isArray(kept)) kept = [];
      for (const p of kept) if (p && typeof p.nonce === 'string' && typeof p.chan === 'string' && !items.has(p.nonce)) { p.attachmentIds ??= []; p.files ??= [];
        if (p.status === 'failed') items.set(p.nonce, p); else if (now() - (p.at ?? 0) > PATIENCE) { items.set(p.nonce, p); fail(p, 'the app was closed before it was sent'); } else this.send(p); }
      save(); return kept.length;
    },
  };
}
