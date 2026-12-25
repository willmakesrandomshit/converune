// Web Push without payloads. A push carries no message content at all (so there is nothing to encrypt, and the push
// service learns only that "something happened"); the service worker shows a generic notification. Authentication to the
// push service uses VAPID (RFC 8292): an ES256 JWT signed with a P-256 key, built with node:crypto only.
import { createPublicKey, generateKeyPairSync, sign, createPrivateKey } from 'node:crypto';

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export interface Vapid { privateJwk: Record<string, string>; publicKey: string }

export function makeVapid(): Vapid {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  return { privateJwk: privateKey.export({ format: 'jwk' }) as Record<string, string>, publicKey: b64u(Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')])) };
}

/** What somebody wants to be told on one device: their level, single channels, what is muted, and quiet hours. */
export interface Wants { level: 'all' | 'mentions' | 'none'; channels: Record<string, 'all' | 'mentions' | 'none'>; muted: string[]; snoozed: Record<string, number>; quiet: [number, number, number] | null; /** a level for a whole rune */ runes?: Record<string, 'all' | 'mentions' | 'none'>; /** runes where @everyone and @here are not for this person */ calm?: string[] }
const LEVEL = (x: unknown) => (x === 'mentions' || x === 'none' ? x : 'all'), ID = /^[0-9a-f-]{36}$/;
export function readWants(v: any): Wants {
  const q = Array.isArray(v?.quiet) && v.quiet.length === 3 && v.quiet.every((n: unknown) => Number.isInteger(n) && Math.abs(n as number) <= 1440) ? v.quiet as [number, number, number] : null;
  const runes = Object.fromEntries(Object.entries(v?.runes ?? {}).filter(([k]) => ID.test(k)).slice(0, 500).map(([k, x]) => [k, LEVEL(x)])) as Wants['channels'], calm = (Array.isArray(v?.calm) ? v.calm : []).map(String).filter((x: string) => ID.test(x)).slice(0, 500);
  return { ...(Object.keys(runes).length ? { runes } : {}), ...(calm.length ? { calm } : {}), level: LEVEL(v?.level), channels: Object.fromEntries(Object.entries(v?.channels ?? {}).filter(([k]) => ID.test(k)).slice(0, 500).map(([k, x]) => [k, LEVEL(x)])), muted: (Array.isArray(v?.muted) ? v.muted : []).map(String).filter((x: string) => ID.test(x)).slice(0, 500),
    snoozed: Object.fromEntries(Object.entries(v?.snoozed ?? {}).filter(([k, t]) => ID.test(k) && Number.isSafeInteger(t)).slice(0, 200)) as Record<string, number>, quiet: q };
}
/** `crowd`: a large rune, where only what is meant for you is worth a buzz unless you asked for everything in that channel. */
export function worthTelling(w: Wants, about: { channel: string; rune?: string; dm: boolean; mention: boolean; crowd: boolean; /** meant for them only because it called everybody */ everyone?: boolean }, nowMs = Date.now()): boolean {
  if (w.level === 'none' || (w.snoozed?.[about.channel] ?? 0) > nowMs || w.muted.includes(about.channel) || (about.rune && w.muted.includes(about.rune))) return false;
  if (w.quiet) { const [a, b, zone] = w.quiet, m = ((Math.floor(nowMs / 60_000) + zone) % 1440 + 1440) % 1440; if (a <= b ? m >= a && m < b : m >= a || m < b) return false; }
  const own = w.channels[about.channel] ?? (about.rune ? w.runes?.[about.rune] : undefined), level = own ?? w.level; if (level === 'none') return false;
  return about.dm || (about.mention && !(about.everyone && about.rune && w.calm?.includes(about.rune))) || (level === 'all' && (!about.crowd || own === 'all'));
}

export function vapidHeaders(endpoint: string, v: Vapid, subject: string, nowMs = Date.now(), urgent = false): Record<string, string> {
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject }));
  const sig = sign('sha256', Buffer.from(`${header}.${body}`), { key: createPrivateKey({ key: v.privateJwk as any, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  // Kept for a day, so a phone that is asleep or without signal still hears of it; a newer one replaces an older one that is still waiting.
  return { authorization: `vapid t=${header}.${body}.${b64u(sig)}, k=${v.publicKey}`, ttl: '86400', topic: 'converune', urgency: urgent ? 'high' : 'normal' };
}

export function publicKeyObject(v: Vapid) {
  const raw = Buffer.from(v.publicKey, 'base64url');
  return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)) } as any, format: 'jwk' });
}
