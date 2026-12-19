// A portable copy of locally cached message payloads and attachment decryption
// keys. Never serialize group ratchets, device identity or unused key packages.
const utf8 = new TextEncoder();
const maxBytes = 32*1024*1024;
const params = (scope,iv) => ({name:'AES-GCM',iv,additionalData:utf8.encode('converune-history-v1:'+scope)});
const importKey = bytes => crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);

export async function sealHistory(scope,entries) {
  const text = utf8.encode(JSON.stringify(entries));
  if (text.length > maxBytes) throw Error('History exceeds the 32 MB backup limit');
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(params(scope,iv),await importKey(bytes),text);
  return {key:btoa(String.fromCharCode(...bytes)),file:new Blob([iv,data],{type:'application/octet-stream'})};
}

export async function openHistory(scope,file,encoded,sanitize) {
  if (file.size > maxBytes+28 || file.size < 30) throw Error('Invalid file size');
  const buffer = new Uint8Array(await file.arrayBuffer());
  const bytes = Uint8Array.from(atob(encoded.trim()),c => c.charCodeAt(0));
  if (bytes.length !== 32) throw Error('Invalid key');
  const plain = await crypto.subtle.decrypt(params(scope,buffer.slice(0,12)),await importKey(bytes),buffer.slice(12));
  const entries = JSON.parse(new TextDecoder().decode(plain));
  if (!Array.isArray(entries)) throw Error('Invalid backup');
  return entries.map(([id,value]) => {
    const clean = sanitize(value);
    if (!/^pt:[0-9a-f-]{36}$/.test(id) || !clean) throw Error('Invalid entry');
    return [id,clean];
  });
}
