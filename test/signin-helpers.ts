// A stand-in for Google and Discord, and a mailbox. `who` is the person who presses "allow" next.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Mail } from '../src/signin.ts';
import { call } from './helpers.ts';

export const GOOGLE = { id: '123456-abc.apps.googleusercontent.com', secret: 'fake-google-secret-1' }, DISCORD = { id: '123456789012345678', secret: 'fake-discord-secret' };
export async function providers() {
  const who = { google: { sub: 'g-1', email: 'maya@example.com', email_verified: true } as any, discord: { id: '900000000000000001', username: 'wren.x', email: 'wren@example.com', verified: true } as any, tweak: {} as any };
  const codes = new Map<string, { nonce?: string; challenge?: string }>();
  const server = createServer(async (q, r) => {
    const u = new URL(q.url!, 'http://x'), send = (s: number, b: unknown) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(b)); };
    if (u.pathname.endsWith('/auth') || u.pathname.endsWith('/authorize')) {
      const code = randomBytes(8).toString('hex'); codes.set(code, { nonce: u.searchParams.get('nonce') ?? undefined, challenge: u.searchParams.get('code_challenge') ?? undefined });
      r.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=${code}&state=${u.searchParams.get('state')}` }); return void r.end();
    }
    if (u.pathname.endsWith('/token')) {
      let raw = ''; for await (const c of q) raw += c; const b = new URLSearchParams(raw), app = [GOOGLE, DISCORD].find((a) => a.id === b.get('client_id') && a.secret === b.get('client_secret'));
      if (!app) return send(401, { error: 'invalid_client' });
      const c = codes.get(b.get('code')!); codes.delete(b.get('code')!); if (!c) return send(400, { error: 'invalid_grant' });
      if (app === DISCORD) return send(200, { access_token: 'tok' });
      if (createHash('sha256').update(b.get('code_verifier') ?? '').digest('base64url') !== c.challenge) return send(400, { error: 'invalid_grant' });
      return send(200, { id_token: ['x', Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: GOOGLE.id, exp: Date.now() / 1000 + 600, nonce: c.nonce, ...who.google, ...who.tweak })).toString('base64url'), 'x'].join('.') });
    }
    if (u.pathname.endsWith('/@me')) return send(200, who.discord);
    send(404, {});
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { who, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
export function mailbox() {
  const mails: Mail[] = [];
  return { mails, send: async (m: Mail) => { mails.push(m); }, last: (to: string) => mails.filter((m) => m.to === to).at(-1), token: (to: string) => mails.filter((m) => m.to === to).at(-1)?.text.match(/#\/mail\/([\w-]+)/)?.[1] };
}
export async function setUp(base: string, token: string) {
  const origin = new URL(base).origin;
  return [await call(base, 'PUT', '/admin/signin/google', token, { ...GOOGLE, origin }), await call(base, 'PUT', '/admin/signin/discord', token, { ...DISCORD, origin }),
    await call(base, 'PUT', '/admin/signin/mail', token, { host: 'smtp.example.com', port: '587', user: 'me', pass: 'fake-mail-pass', from: 'hello@example.com', test: 'boss@example.com', origin })].map((r) => r.status);
}
