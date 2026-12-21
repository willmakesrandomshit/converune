// Link previews. The server fetches a URL on a user's behalf, which is a classic SSRF vector, so every hop is validated:
// http(s) only, ports 80/443 only, no credentials, resolved addresses must be public (checked inside the connection's own
// DNS lookup so a rebinding trick cannot swap the address after validation), redirects re-validated, tiny time and size limits.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const V6_BLOCKED = new net.BlockList();
// unspecified, loopback, unique-local, link-local, site-local, multicast, NAT64, documentation, Teredo, 6to4
for (const [n, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['64:ff9b::', 32], ['2001:db8::', 32], ['2001::', 32], ['2002::', 16]] as const) V6_BLOCKED.addSubnet(n, bits, 'ipv6');
function groups(ip: string): number[] {
  const canon = new URL(`http://[${ip.split('%')[0]}]/`).hostname.slice(1, -1); // hex groups only, however it was written
  const [l, r] = canon.split('::'), left = l ? l.split(':') : [], right = r ? r.split(':') : [];
  return (r === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]).map((x) => parseInt(x, 16));
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    if (V6_BLOCKED.check(ip.split('%')[0], 'ipv6')) return true;
    // Addresses that wrap an IPv4 one can be spelled several ways (::ffff:127.0.0.1 is also ::ffff:7f00:1), so read the bits.
    const g = groups(ip);
    if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return isPrivateIp([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.'));
    return false;
  }
  return true;
}

export interface Preview { url: string; title: string | null; description: string | null; site: string | null; image: string | null }
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
const meta = (html: string, key: string) => {
  for (const m of html.matchAll(/<meta\s+([^>]+)>/gi)) {
    const a = m[1], k = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(a)?.[1]?.toLowerCase(), c = /content\s*=\s*["']([^"']*)["']/i.exec(a)?.[1];
    if (k === key && c) return decode(c).slice(0, 300);
  }
  return null;
};

export function parsePreview(url: string, html: string): Preview {
  const title = meta(html, 'og:title') ?? (/<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html)?.[1] ? decode(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html)![1]).slice(0, 200) : null);
  let image: string | null = null;
  try { const i = new URL(meta(html, 'og:image') ?? meta(html, 'twitter:image') ?? '', url); if (/^https?:$/.test(i.protocol) && i.href !== new URL(url).href) image = i.href; } catch { /* no usable image */ }
  return { image, url, title, description: meta(html, 'og:description') ?? meta(html, 'description'), site: meta(html, 'og:site_name') };
}

interface Reply { status: number; location?: string; type: string; body: string; bytes?: Buffer }
function once(u: URL, allowPrivate: boolean, image = 0): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const lookup = ((host: string, options: any, cb: any) => dns.lookup(host, options, (err, address, family) => {
      if (err) return cb(err, address, family);
      const list: { address: string }[] = Array.isArray(address) ? address : [{ address: address as string }];
      if (!allowPrivate && list.some((a) => isPrivateIp(a.address))) return cb(new Error('blocked address'), address, family);
      cb(null, address, family);
    })) as any;
    const req = lib.request({ protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: u.pathname + u.search, method: 'GET', lookup, timeout: 4000,
      headers: { 'user-agent': 'ConveruneLinkPreview/1 (+https://wilbot.link/converune)', accept: image ? 'image/*' : 'text/html', 'accept-encoding': 'identity' } }, (res) => {
      const type = String(res.headers['content-type'] ?? '');
      if ((res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400) { res.resume(); return resolve({ status: res.statusCode!, location: String(res.headers.location ?? ''), type, body: '' }); }
      if (image) { // binary: over the limit is a failure, never a truncated picture
        let size = 0; const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => { size += d.length; if (size > image) return void res.destroy(new Error('too large')); chunks.push(d); });
        res.on('error', reject); res.on('end', () => resolve({ status: res.statusCode ?? 0, type, body: '', bytes: Buffer.concat(chunks) })); return;
      }
      if (!/^text\/html\b/i.test(type)) { res.destroy(); return resolve({ status: res.statusCode ?? 0, type, body: '' }); }
      let size = 0; const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => { size += d.length; chunks.push(d); if (size > 256 * 1024) res.destroy(); });
      const end = () => resolve({ status: res.statusCode ?? 0, type, body: Buffer.concat(chunks).toString('utf8').slice(0, 256 * 1024) });
      res.on('end', end); res.on('close', end);
    });
    const deadline = setTimeout(() => req.destroy(new Error('timeout')), 10_000); req.on('close', () => clearTimeout(deadline));
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject); req.end();
  });
}

async function guarded(raw: string, opts: { allowPrivate?: boolean }, image = 0): Promise<{ url: string; r: Reply }> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('invalid url'); }
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http and https links can be previewed');
    if (u.username || u.password) throw new Error('links with credentials are not previewed');
    if (!opts.allowPrivate && u.port && u.port !== '80' && u.port !== '443') throw new Error('unsupported port');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !opts.allowPrivate && isPrivateIp(host)) throw new Error('blocked address');
    const r = await once(u, !!opts.allowPrivate, image);
    if (r.status >= 300 && r.status < 400 && r.location) { u = new URL(r.location, u); continue; }
    if (r.status !== 200 || !(image ? r.bytes?.length : r.body)) throw new Error('nothing to preview');
    return { url: u.href, r };
  }
  throw new Error('too many redirects');
}

export async function fetchPreview(raw: string, opts: { allowPrivate?: boolean } = {}): Promise<Preview> {
  const { url, r } = await guarded(raw, opts); return parsePreview(url, r.body);
}
/** Same checks as a page fetch. The caller must sniff the bytes: the declared type is not trusted. */
export async function fetchImage(raw: string, maxBytes: number, opts: { allowPrivate?: boolean } = {}): Promise<Buffer> {
  return (await guarded(raw, opts, maxBytes)).r.bytes!;
}
