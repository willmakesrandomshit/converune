// What a feature module gets from the server: the database, the shared checks, and ways to tell people. Modules never decide on their own who may see a channel.
import type { IncomingMessage } from 'node:http';
export interface Place { id: string; community_id: string }
export interface Deps {
  one(sql: string, ...a: any[]): any; all(sql: string, ...a: any[]): any[]; run(sql: string, ...a: any[]): any; tx<T>(f: () => T): T;
  str(v: unknown, min: number, max: number, what: string): string; jbody(req: IncomingMessage): Promise<any>; lim(key: string, max: number, ms: number): void;
  /** Throws "not found" for a channel this person cannot see. */ channelFor(id: string, uid: string): Place & { kind: string };
  canSee(ch: Place, uid: string): boolean; canSend(ch: Place, uid: string): boolean;
  can(cid: string, uid: string, perm: string): boolean; member(cid: string, uid: string): boolean; /** Owner or admin. */ admin(cid: string, uid: string): boolean; requirePerm(cid: string, uid: string, perm: string): void;
  /** Timeout, rules and waiting time for new members: throws when somebody may not write in this rune right now. */ mayPost(cid: string, uid: string): void;
  /** Auto-moderation for text that is not a message. */ check(ch: Place, uid: string, text: string): void;
  audit(cid: string, uid: string, action: string, target?: string, detail?: string): void; announce(cid: string, event: unknown): void;
  /** Tells one person, on their open apps or else by push, as far as their settings allow. */ tell(uid: string, event: unknown, about: { channel: string; rune: string }): void;
}
export type Reply = readonly [number, unknown] | { raw: true; status: number; headers: Record<string, string>; body: Buffer | string } | null;
export const UUID = '([0-9a-f-]{36})';
