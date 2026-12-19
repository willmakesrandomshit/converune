// Search data stays on this device. One encrypted snapshot per visited conversation,
// with a separate database per account and deployment. No attachment keys or files.
export function createIndex(store) {
  const encode = new TextEncoder();
  let generation = 0;
  const aad = (id,iv) => ({name:'AES-GCM',iv,additionalData:encode.encode(id)});
  function pieces(text) {
    const out = new Set();
    for (let i=0; i+3<=text.length; i++) out.add(text.slice(i,i+3));
    return out;
  }
  return {
    async put(channel,rev,rows) {
      const epoch = generation;
      const entries = rows.filter(m => !m.deleted && !m.lost).map(m => ({
        id:m.id, author:m.author, createdAt:m.createdAt, content:m.content, pinned:m.pinned,
        attachments:m.attachments.map(a => ({mime:a.mime})),
      }));
      const terms = new Map();
      let remaining = 200000;
      for (let i=0;i<entries.length;i++) {
        for (const gram of pieces(entries[i].content.toLowerCase())) {
          if (--remaining < 0) break;
          if (!terms.has(gram)) terms.set(gram,[]);
          terms.get(gram).push(i);
        }
        if (remaining < 0) { terms.clear(); break; } // fallback to scanning large snapshots
      }
      const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plain = encode.encode(JSON.stringify({rev,entries,terms:[...terms]}));
      const data = await crypto.subtle.encrypt(aad(channel,iv),key,plain);
      if (epoch === generation) await store.set(channel,{key,iv,data});
    },
    async candidates(channel,rev,query) {
      const record = await store.get(channel);
      if (!record) return null;
      const bytes = await crypto.subtle.decrypt(aad(channel,record.iv),record.key,record.data);
      const snapshot = JSON.parse(new TextDecoder().decode(bytes));
      if (snapshot.rev !== rev) return null;
      const terms = new Map(snapshot.terms);
      if (!terms.size) return snapshot.entries;
      const words = query.toLowerCase().split(/\s+/).filter(t => !t.includes(':'));
      let best = null;
      for (const word of words) for (const gram of pieces(word)) {
        const ids = terms.get(gram);
        if (!ids) return [];
        if (!best || ids.length < best.length) best = ids;
      }
      return best ? best.map(i => snapshot.entries[i]) : snapshot.entries;
    },
    forget(id) { generation++; return store.del(id); },
    clear() { generation++; return store.clear(); },
  };
}
