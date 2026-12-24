// Times as people mean them: "every Friday at 19:00 in London" stays at 19:00 when the clocks change.
import { now } from './lib.ts';
export const validZone = (tz: unknown): tz is string => { if (typeof tz !== 'string' || tz.length > 64) return false; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
function wall(t: number, tz: string): number { // the clock on the wall there, as if it were UTC
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(t).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) + (((t % 1000) + 1000) % 1000);
}
/** The moment a wall clock there shows `w`. A time that is skipped in spring becomes the same distance after the change; one that happens twice in autumn is the first. */
function moment(w: number, tz: string): number {
  const off = (t: number) => wall(t, tz) - t, before = off(w - 86_400_000), after = off(w + 86_400_000);
  for (const o of before === after ? [before] : [Math.max(before, after), Math.min(before, after)]) if (wall(w - o, tz) === w) return w - o;
  return w - before;
}
export const addDays = (t: number, days: number, tz: string) => moment(wall(t, tz) + days * 86_400_000, tz);

const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[;,]/g, (c) => '\\' + c), stamp = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** Calendar lines are at most 75 bytes; longer ones continue on the next line after a space. Never cuts a character in half. */
function fold(line: string): string { let out = '', size = 0; for (const ch of line) { const n = Buffer.byteLength(ch); if (size + n > 73) { out += '\r\n '; size = 1; } out += ch; size += n; } return out; }
export interface CalendarEvent { id: string; title: string; description?: string | null; startsAt: number; endsAt?: number | null; where?: string; url?: string; cancelled?: boolean; changes: number; updatedAt: number }
export function calendar(events: CalendarEvent[], host = 'converune'): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Converune//Events//EN', 'CALSCALE:GREGORIAN', ...events.flatMap((e) => ['BEGIN:VEVENT', `UID:${e.id}@${host}`, 'DTSTAMP:' + stamp(e.updatedAt || now()), 'DTSTART:' + stamp(e.startsAt), 'DTEND:' + stamp(e.endsAt ?? e.startsAt + 3600_000),
    'SUMMARY:' + text(e.title), ...(e.description ? ['DESCRIPTION:' + text(e.description)] : []), ...(e.where ? ['LOCATION:' + text(e.where)] : []), ...(e.url ? ['URL:' + e.url] : []), 'SEQUENCE:' + e.changes, 'STATUS:' + (e.cancelled ? 'CANCELLED' : 'CONFIRMED'), 'END:VEVENT']), 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}
