// A small TURN relay (RFC 8656 over UDP) for tests: enough for two browsers to hold a call through it. Not for real use.
import { createSocket, type Socket } from 'node:dgram';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
export const lanAddress = () => Object.values(networkInterfaces()).flat().find((x) => x && !x.internal && x.family === 'IPv4')?.address;
const MAGIC = 0x2112a442;
const attr = (type: number, v: Buffer) => { const b = Buffer.alloc(4 + Math.ceil(v.length / 4) * 4); b.writeUInt16BE(type, 0); b.writeUInt16BE(v.length, 2); v.copy(b, 4); return b; };
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const addr = (ip: string, port: number) => { const b = Buffer.alloc(8); b[1] = 1; b.writeUInt16BE(port ^ (MAGIC >>> 16), 2); b.writeUInt32BE((ip.split('.').reduce((a, x) => a * 256 + Number(x), 0) ^ MAGIC) >>> 0, 4); return b; };
const readAddr = (b: Buffer) => { const n = (b.readUInt32BE(4) ^ MAGIC) >>> 0; return { port: b.readUInt16BE(2) ^ (MAGIC >>> 16), ip: [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.') }; };
function message(type: number, tx: Buffer, attrs: Buffer[], key?: Buffer) {
  const body = Buffer.concat(attrs), head = Buffer.alloc(20); head.writeUInt16BE(type, 0); head.writeUInt32BE(MAGIC, 4); tx.copy(head, 8); head.writeUInt16BE(body.length + (key ? 24 : 0), 2);
  const m = Buffer.concat([head, body]); return key ? Buffer.concat([m, attr(0x0008, createHmac('sha1', key).update(m).digest())]) : m;
}
export async function turnRelay(ip: string, username = 'u', credential = 'p') {
  const realm = 'test', nonce = Buffer.from(randomBytes(8).toString('hex')), key = createHash('md5').update(`${username}:${realm}:${credential}`).digest();
  type Room = { relay: Socket; port: number; to: { address: string; port: number }; channels: Map<number, string>; allowed: Set<string> };
  const rooms = new Map<string, Room>(), main = createSocket('udp4'), seen = { bytes: 0, rooms: 0 };
  const bind = (s: Socket) => new Promise<number>((d, f) => { s.once('error', f); s.bind(0, ip, () => d(s.address().port)); });
  main.on('message', async (m, r) => {
    const id = `${r.address}:${r.port}`, room = rooms.get(id);
    if (m.length >= 4 && m[0]! >= 0x40 && m[0]! < 0x80) { const to = room?.channels.get(m.readUInt16BE(0)); if (room && to) { const [a, p] = to.split(':'), data = m.subarray(4, 4 + m.readUInt16BE(2)); seen.bytes += data.length; room.relay.send(data, Number(p), a); } return; }
    if (m.length < 20 || m.readUInt32BE(4) !== MAGIC) return;
    const type = m.readUInt16BE(0), tx = m.subarray(8, 20), at = new Map<number, Buffer>(); let signed = false;
    for (let i = 20; i + 4 <= m.length;) { const t = m.readUInt16BE(i), n = m.readUInt16BE(i + 2), v = m.subarray(i + 4, i + 4 + n); if (t === 0x0008) { const h = Buffer.from(m.subarray(0, i)); h.writeUInt16BE(i + 4, 2); signed = createHmac('sha1', key).update(h).digest().equals(v); } if (!at.has(t)) at.set(t, v); i += 4 + Math.ceil(n / 4) * 4; }
    const say = (b: Buffer) => main.send(b, r.port, r.address), ok = (...a: Buffer[]) => say(message(type | 0x0100, tx, a, key));
    if (type === 0x0001) return say(message(0x0101, tx, [attr(0x0020, addr(r.address, r.port))]));
    if (type === 0x0016) { const to = at.get(0x0012), data = at.get(0x0013); if (room && to && data) { const p = readAddr(to); if (room.allowed.has(p.ip)) { seen.bytes += data.length; room.relay.send(data, p.port, p.ip); } } return; }
    if (![0x0003, 0x0004, 0x0008, 0x0009].includes(type)) return;
    if (!signed) return say(message(type | 0x0110, tx, [attr(0x0009, Buffer.concat([Buffer.from([0, 0, 4, 1]), Buffer.from('Unauthorized')])), attr(0x0014, Buffer.from(realm)), attr(0x0015, nonce)]));
    if (type === 0x0003) {
      let x = room; if (!x) { const relay = createSocket('udp4'), port = await bind(relay), made: Room = x = { relay, port, to: r, channels: new Map(), allowed: new Set() }; rooms.set(id, made); seen.rooms++;
        relay.on('message', (d, f) => { if (!made.allowed.has(f.address)) return; const ch = [...made.channels].find(([, v]) => v === `${f.address}:${f.port}`)?.[0]; if (ch) { const h = Buffer.alloc(4); h.writeUInt16BE(ch, 0); h.writeUInt16BE(d.length, 2); main.send(Buffer.concat([h, d]), r.port, r.address); } else main.send(message(0x0017, randomBytes(12), [attr(0x0012, addr(f.address, f.port)), attr(0x0013, d)]), r.port, r.address); }); }
      return ok(attr(0x0016, addr(ip, x.port)), attr(0x0020, addr(r.address, r.port)), attr(0x000d, u32(600)));
    }
    if (!room) return say(message(type | 0x0110, tx, [attr(0x0009, Buffer.from([0, 0, 4, 37]))], key));
    if (type === 0x0004) { const n = at.get(0x000d)?.readUInt32BE(0) ?? 600; ok(attr(0x000d, u32(n))); if (!n) { room.relay.close(); rooms.delete(id); } return; }
    const p = readAddr(at.get(0x0012)!); room.allowed.add(p.ip); if (type === 0x0009) room.channels.set(at.get(0x000c)!.readUInt16BE(0), `${p.ip}:${p.port}`); ok();
  });
  const port = await bind(main);
  return { url: `turn:${ip}:${port}?transport=udp`, username, credential, seen, close: () => { for (const x of rooms.values()) x.relay.close(); main.close(); } };
}
