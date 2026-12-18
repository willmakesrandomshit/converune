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

export function vapidHeaders(endpoint: string, v: Vapid, subject: string, nowMs = Date.now()): Record<string, string> {
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject }));
  const sig = sign('sha256', Buffer.from(`${header}.${body}`), { key: createPrivateKey({ key: v.privateJwk as any, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return { authorization: `vapid t=${header}.${body}.${b64u(sig)}, k=${v.publicKey}`, ttl: '60', urgency: 'normal' };
}

export function publicKeyObject(v: Vapid) {
  const raw = Buffer.from(v.publicKey, 'base64url');
  return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)) } as any, format: 'jwk' });
}
