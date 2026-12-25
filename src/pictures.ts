// Camera and screen for calls where nobody's address may be shown. Each browser locks its pictures for one person at a time and
// sends them here on a socket of their own, so video can never hold up voice or chat. This passes on what it cannot open.
import type { WebSocket, RawData } from 'ws';

export const PIECE_MAX = 61_000;
const WINDOW = 10_000, PER_WINDOW = 20e6, BACKLOG = 1_500_000;

type Seat = { ws: WebSocket; user: string; channel: string; session: string; spent: number; since: number; alive: boolean; told: boolean };

export function pictureRelay(o: {
  /** Still in this call, on the same sign-in. `sending` also asks whether they may be seen there. */
  inCall(channel: string, user: string, session: string, sending: boolean): boolean;
  /** Whether these two may see each other at all. */
  may(from: string, to: string): boolean;
  capBytes: number; used(): number; add(bytes: number): void; now(): number;
}) {
  const seats = new Map<string, Seat>(); let pending = 0;
  const known = new Map<string, { ok: boolean; at: number }>(); // asked for every piece, so remembered briefly
  const may = (from: string, to: string) => { const k = from + to, t = o.now(); let v = known.get(k); if (!v || t - v.at > 5000) { if (known.size > 2000) known.clear(); known.set(k, v = { ok: o.may(from, to), at: t }); } return v.ok; };
  const flush = () => { if (pending) o.add(pending); pending = 0; };
  const timer = setInterval(() => { flush(); for (const s of seats.values()) { if (!s.alive) s.ws.terminate(); else { s.alive = false; s.ws.ping(); } } }, 15_000);
  timer.unref();

  function pass(s: Seat, raw: Buffer) {
    if (raw.length < 40 || raw.length > PIECE_MAX) return;
    const t = o.now(); if (t - s.since >= WINDOW) { s.since = t; s.spent = 0; }
    if ((s.spent += raw.length) > 3 * PER_WINDOW) return void s.ws.close(4429, 'far too much');
    if (s.spent > PER_WINDOW || !o.inCall(s.channel, s.user, s.session, true)) return;
    const h = raw.toString('hex', 0, 16), target = seats.get(`${s.channel}:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
    if (!target || target === s || target.ws.readyState !== 1 || target.ws.bufferedAmount > BACKLOG || !o.inCall(target.channel, target.user, target.session, false) || !may(s.user, target.user)) return;
    if (o.used() + pending + raw.length > o.capBytes) { if (!s.told) { s.told = true; s.ws.send(JSON.stringify({ type: 'pictures.full' })); } return; }
    pending += raw.length; if (pending > 5e6) flush();
    raw.write(s.user.replaceAll('-', ''), 0, 16, 'hex'); target.ws.send(raw, { binary: true });
  }

  return {
    join(ws: WebSocket, user: string, channel: string, session: string) {
      const key = `${channel}:${user}`; seats.get(key)?.ws.close(4409, 'replaced');
      const s: Seat = { ws, user, channel, session, spent: 0, since: o.now(), alive: true, told: false }; seats.set(key, s);
      ws.on('pong', () => { s.alive = true; });
      ws.on('message', (raw: RawData, binary: boolean) => { if (binary) pass(s, raw as Buffer); });
      ws.on('close', () => { if (seats.get(key) === s) seats.delete(key); });
      ws.send(JSON.stringify({ type: 'pictures.ready' }));
    },
    close() { clearInterval(timer); flush(); for (const s of seats.values()) s.ws.terminate(); seats.clear(); },
  };
}
