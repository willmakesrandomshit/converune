// Papers: pages a rune works on together (projects, and guides in encrypted runes). This part opens and seals them and passes keys on; what they look like is
// decided in projects.js and sealed-guides.js. In an encrypted rune nothing readable is ever sent, and nothing readable that arrives is believed.
export function createPapers(k) {
  const { S, api } = k, asked = new Map(), served = new Map(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const locked = async (cid) => !!S.communities.find((c) => c.id === cid)?.e2ee || !!(S.e2ee && await S.e2ee.hasGroup(cid)); // a rune this device has keys for was encrypted, whatever the server says now
  const known = (cid) => async (uid) => (await api('GET', `/communities/${cid}/signers/${uid}`)).keys;
  const ready = () => { if (!S.e2ee) throw new Error('Encryption is not ready on this device yet. Try again in a moment.'); return S.e2ee; };

  /** Reads one. `state`: ok, waiting (nobody has passed on the key yet) or forged (it is not what it claims to be). */
  async function open(p) {
    if (!await locked(p.communityId)) { if (p.sealed) return { ...p, state: 'forged', why: 'It is sealed, but this rune is not encrypted' }; try { return { ...p, state: 'ok', data: JSON.parse(p.body), sure: true }; } catch { return { ...p, state: 'forged', why: 'It cannot be read' }; } }
    if (!p.sealed) return { ...p, state: 'forged', why: 'This rune is encrypted, but the server sent a page that is not' };
    const e = ready(); if (!await e.hasPaperKey(p.id, p.kid)) await e.syncCommunity(p.communityId).catch(() => {});
    try {
      const got = await e.openPaper(p, known(p.communityId)); if (got) { if (asked.delete(p.id)) api('DELETE', `/papers/${p.id}/want`).catch(() => {}); return { ...p, ...got, state: 'ok' }; }
    } catch (x) { if (!x.forged) throw x; return { ...p, state: 'forged', why: x.message }; }
    if (!p.past && Date.now() - (asked.get(p.id) ?? 0) > 30_000) { asked.set(p.id, Date.now()); await api('POST', `/papers/${p.id}/want`).catch(() => {}); } return { ...p, state: 'waiting' };
  }
  const get = async (id) => open(await api('GET', '/papers/' + id));
  /** Everything of a kind, opened. The list itself has no titles, because the server may not know them. */
  async function list(cid, kind) {
    const d = await api('GET', `/communities/${cid}/papers?kind=${kind}`), papers = []; const todo = [...d.papers];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let p; (p = todo.shift());) try { papers.push(await get(p.id)); } catch (e) { if (e.status !== 404) throw e; } })); return { ...d, papers: papers.sort((a, b) => a.archived - b.archived || b.updatedAt - a.updatedAt) };
  }
  async function make(cid, channelId, kind, data, quotes) {
    const id = crypto.randomUUID(); let box = { body: JSON.stringify(data) };
    if (await locked(cid)) { const e = ready(); box = { sealed: true, ...await e.sealPaper({ paper: id, channel: channelId, n: 1, data }) }; await e.sharePaperKey(cid, channelId, id, box.kid); }
    return open(await api('POST', `/channels/${channelId}/papers`, { id, kind, quotes, ...box }));
  }
  /** Stores the next version of an opened paper. Fails with `data.version` when somebody was quicker. */
  async function save(p, data, quotes) {
    for (let fresh = p.newKey, i = 0; ; i++) {
      let box = { body: JSON.stringify(data) };
      if (await locked(p.communityId)) { const e = ready(); box = { sealed: true, ...await e.sealPaper({ paper: p.id, channel: p.channelId, n: p.version + 1, kid: fresh ? undefined : p.kid, data }) }; if (box.kid !== p.kid) await e.sharePaperKey(p.communityId, p.channelId, p.id, box.kid); }
      try { return await open(await api('PUT', '/papers/' + p.id, { version: p.version, quotes, ...box })); } catch (e) { if (!e.data?.newKey || i) throw e; fresh = true; }
    }
  }
  /** Makes one small change on top of whatever is there now, so that two people at once both get what they did. `change` returns false when there is nothing left to do. */
  async function update(id, change) {
    for (let i = 0; ; i++) {
      const p = await get(id); if (p.state !== 'ok') throw new Error('This cannot be changed right now'); const data = structuredClone(p.data); if (change(data) === false) return p;
      try { return await save(p, data); } catch (e) { if (!e.data?.version || i > 5) throw e; await wait(60 + Math.random() * 200 * (i + 1)); }
    }
  }
  /** Passes a key on to somebody who asked for it. One device does it: the server says which. */
  async function give(w, cid) {
    if (!S.e2ee || !await S.e2ee.hasPaperKey(w.paperId, w.kid)) return; await wait(Math.random() * 1500);
    try { if ((await api('POST', `/papers/${w.paperId}/give`, { userId: w.userId })).go) { await S.e2ee.maintainCommunity(cid); await S.e2ee.sharePaperKey(cid, w.channelId, w.paperId, w.kid); } } catch (e) { console.warn('passing a key on', e); }
  }
  /** For a device that just came online: who has been waiting? */
  async function serve(cid) { if (Date.now() - (served.get(cid) ?? 0) < 60_000) return; served.set(cid, Date.now()); for (const w of (await api('GET', `/communities/${cid}/papers/wants`)).wants) await give(w, cid); }
  /** Looks again until the key is there, for as long as `box` is on the screen. */
  async function until(id, box, then) { for (let i = 0; ; i++) { await wait(Math.min(1500 + i * 1000, 10_000)); if (!box.isConnected) return; try { const p = await get(id); if (p.state !== 'waiting') return void (box.isConnected && then(p)); } catch { return; } } }
  return { open, get, list, make, save, update, give, serve, until, locked };
}
