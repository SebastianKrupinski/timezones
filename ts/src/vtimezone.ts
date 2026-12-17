/**
 * Renders a zone's observances as an iCalendar (RFC 5545) VTIMEZONE: every
 * observance is one STANDARD or DAYLIGHT block. The generator writes the
 * data/zones/<id>.ics files with it too.
 */
import { finalChange, observanceAt, parseLocal, parseOffset } from './offsets.ts';
import type { Observance, ZoneEntry } from './types.ts';

export interface VtimezoneOptions {
  /** Keep only what is needed from this instant on (a Date or epoch milliseconds): the observance in force then and every later one */
  from?: Date | number | null;
  /** TZURL is this followed by "<zone id>.ics"; no TZURL when absent */
  tzurl?: string | null;
}

/** "1996-03-31T02:00:00" -> "19960331T020000" */
const basic = (value: string): string => value.replace(/[-:]/g, '');

/** "+05:30" -> "+0530", "-04:56:02" -> "-045602" */
const offsetText = (value: string): string => value.replace(/:/g, '');

/** "19201028T070000Z" for UTC epoch seconds */
const utcText = (seconds: number): string => `${basic(new Date(seconds * 1000).toISOString().slice(0, 19))}Z`;

/** RFC 5545 line folding: lines over 75 octets continue on lines starting with a space */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(` ${line.slice(i, i + 74)}`);
  return parts.join('\r\n');
}

/** Lines folded and ended with CRLF */
export const contentLines = (list: string[]): string => list.map(line => `${fold(line)}\r\n`).join('');

/** The RRULE value for an observance with a rule; its `end` becomes UNTIL, in UTC */
export function rruleText(o: Observance): string {
  const r = o.rule;
  if (!r) throw new Error(`Observance ${o.start} has no rule`);
  let text = `FREQ=YEARLY;BYMONTH=${r.month}`;
  if (r.day !== undefined) text += `;BYMONTHDAY=${r.day}`;
  if (r.days) text += `;BYMONTHDAY=${Array.from({ length: r.days[1] - r.days[0] + 1 }, (_, i) => r.days![0] + i).join(',')}`;
  if (r.weekday) text += `;BYDAY=${r.week ?? ''}${r.weekday}`;
  if (o.end) text += `;UNTIL=${utcText(parseLocal(o.end) - parseOffset(o.from))}`;
  return text;
}

/** The observances needed from an instant (UTC epoch seconds) on: the one in force then and every one with a change after it */
export function observancesFrom(observances: Observance[], instant: number): Observance[] {
  const current = observanceAt(observances, instant);
  return observances.filter(o => {
    const last = finalChange(o);
    return o === current || last === null || last > instant;
  });
}

/** The VTIMEZONE component for a zone, with CRLF line endings */
export function renderVtimezone(id: string, entry: ZoneEntry, options: VtimezoneOptions = {}): string {
  const from = options.from ?? null;
  const observances = from === null
    ? entry.observances
    : observancesFrom(entry.observances, Math.floor((from instanceof Date ? from.getTime() : from) / 1000));
  const out = ['BEGIN:VTIMEZONE', `TZID:${id}`];
  if (options.tzurl) out.push(`TZURL:${options.tzurl}${id}.ics`);
  out.push(`X-LIC-LOCATION:${id}`);
  if (entry.proleptic !== null && observances[0] === entry.observances[0]) out.push(`X-PROLEPTIC-TZNAME:${entry.proleptic}`);
  for (const o of observances) {
    const kind = o.type === 'daylight' ? 'DAYLIGHT' : 'STANDARD';
    out.push(`BEGIN:${kind}`, `TZNAME:${o.name}`, `TZOFFSETFROM:${offsetText(o.from)}`, `TZOFFSETTO:${offsetText(o.to)}`, `DTSTART:${basic(o.start)}`);
    if (o.rule) out.push(`RRULE:${rruleText(o)}`);
    out.push(`END:${kind}`);
  }
  out.push('END:VTIMEZONE');
  return contentLines(out);
}
