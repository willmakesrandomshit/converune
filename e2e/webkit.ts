import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

/** Safari's own engine at iPhone size. macOS only, needs the command line tools. It has no touch screen and no on-screen keyboard. */
export function openWebKit() {
  const dir = mkdtempSync(join(tmpdir(), 'converune-webkit-')), bin = join(dir, 'webkit');
  execFileSync('swiftc', [join(import.meta.dirname, 'webkit.swift'), '-o', bin], { stdio: 'inherit' });
  const child = spawn(bin, { stdio: ['pipe', 'pipe', 'ignore'] }), waiting: ((v: any) => void)[] = [];
  createInterface({ input: child.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  child.on('exit', () => { for (const w of waiting.splice(0)) w({ error: 'the browser closed' }); });
  const send = async (op: string, arg: string) => {
    const r = await new Promise<any>((done) => { waiting.push(done); child.stdin.write(JSON.stringify({ op, arg }) + '\n'); });
    if (r.error) throw new Error(`${r.error}\n  in: ${arg.slice(0, 200)}`);
    return r.ok;
  };
  /** Runs a function in the page. Only its text is sent, so pass what it needs as arguments. */
  const run = async <T, A extends unknown[]>(fn: (...a: A) => T, ...args: A): Promise<Awaited<T>> =>
    JSON.parse(await send('js', `const r = await (${fn})(...${JSON.stringify(args)}); return JSON.stringify(r === undefined ? null : r)`));
  const until = async <A extends unknown[]>(fn: (...a: A) => unknown, ...args: A) => {
    for (const end = Date.now() + 12000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await run(fn, ...args)) return;
    throw new Error('timed out waiting for ' + fn);
  };
  return { goto: (url: string) => send('goto', url), shot: (path: string) => send('shot', path), run, until, close: () => { child.kill(); rmSync(dir, { recursive: true, force: true }); } };
}
