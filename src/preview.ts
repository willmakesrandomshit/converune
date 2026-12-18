// Link previews. The server fetches a URL on a user's behalf, which is a classic SSRF vector, so every hop is validated:
// http(s) only, ports 80/443 only, no credentials, resolved addresses must be public (checked inside the connection's own
// DNS lookup so a rebinding trick cannot swap the address after validation), redirects re-validated, tiny time and size limits.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::' || l === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l); if (mapped) return isPrivateIp(mapped[1]);
    return /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith('ff') || l.startsWith('64:ff9b') || l.startsWith('2001:db8');
  }
  return true;
}

export interface Preview { url: string; title: string | null; description: string | null; site: string | null }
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
  return { url, title, description: meta(html, 'og:description') ?? meta(html, 'description'), site: meta(html, 'og:site_name') };
}

function once(u: URL, allowPrivate: boolean): Promise<{ status: number; location?: string; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const lookup = ((host: string, options: any, cb: any) => dns.lookup(host, options, (err, address, family) => {
      if (err) return cb(err, address, family);
      const list: { address: string }[] = Array.isArray(address) ? address : [{ address: address as string }];
      if (!allowPrivate && list.some((a) => isPrivateIp(a.address))) return cb(new Error('blocked address'), address, family);
      cb(null, address, family);
    })) as any;
    const req = lib.request({ protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: u.pathname + u.search, method: 'GET', lookup, timeout: 4000,
      headers: { 'user-agent': 'ConveruneLinkPreview/1 (+https://wilbot.link/converune)', accept: 'text/html', 'accept-encoding': 'identity' } }, (res) => {
      const type = String(res.headers['content-type'] ?? '');
      if ((res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400) { res.resume(); return resolve({ status: res.statusCode!, location: String(res.headers.location ?? ''), type, body: '' }); }
      if (!/^text\/html\b/i.test(type)) { res.destroy(); return resolve({ status: res.statusCode ?? 0, type, body: '' }); }
      let size = 0; const chunks: Buffer[] = [];
      res.on('data', (d: Buffer) => { size += d.length; chunks.push(d); if (size > 256 * 1024) res.destroy(); });
      const end = () => resolve({ status: res.statusCode ?? 0, type, body: Buffer.concat(chunks).toString('utf8').slice(0, 256 * 1024) });
      res.on('end', end); res.on('close', end);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject); req.end();
  });
}

export async function fetchPreview(raw: string, opts: { allowPrivate?: boolean } = {}): Promise<Preview> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('invalid url'); }
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http and https links can be previewed');
    if (u.username || u.password) throw new Error('links with credentials are not previewed');
    if (!opts.allowPrivate && u.port && u.port !== '80' && u.port !== '443') throw new Error('unsupported port');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !opts.allowPrivate && isPrivateIp(host)) throw new Error('blocked address');
    const r = await once(u, !!opts.allowPrivate);
    if (r.status >= 300 && r.status < 400 && r.location) { u = new URL(r.location, u); continue; }
    if (r.status !== 200 || !r.body) throw new Error('nothing to preview');
    return parsePreview(u.href, r.body);
  }
  throw new Error('too many redirects');
}
