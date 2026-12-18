// @ts-ignore plain JS module shared with the browser
import { E2EE, memoryStore } from '../client/e2ee.js';
import { call } from './helpers.ts';

/** A real E2EE client (the same code the browser runs) acting for one test user against a live test server. */
export async function e2eeClient(base: string, user: { token: string; id: string }) {
  const api = async (method: string, path: string, body?: unknown) => {
    const r = await call(base, method, path, user.token, body);
    if (r.status >= 400) throw Object.assign(new Error(r.data.error ?? 'http ' + r.status), { status: r.status });
    return r.data;
  };
  const store = memoryStore();
  const c = new E2EE({ api, store, userId: user.id });
  await c.init();
  return { c: c as any, store, api };
}
