/**
 * Renders a zone entry of timezones.json as an iCalendar (RFC 5545)
 * VTIMEZONE in a complete VCALENDAR file, for data/zones/<id>.ics. Every
 * observance maps to one STANDARD or DAYLIGHT block.
 */

import type { Observance, ZoneEntry } from '../ts/src/types.ts';
import { formatUtc, parseDateTime, parseOffset } from './calendar.ts';

/** The RRULE value for an observance with a rule; its `end` becomes UNTIL, in UTC */
export function rruleText(o: Observance): string {
  const r = o.rule;
  if (!r) throw new Error(`Observance ${o.start} has no rule`);
  let text = `FREQ=YEARLY;BYMONTH=${r.month}`;
  if (r.day !== undefined) text += `;BYMONTHDAY=${r.day}`;
  if (r.days) text += `;BYMONTHDAY=${Array.from({ length: r.days[1] - r.days[0] + 1 }, (_, i) => r.days![0] + i).join(',')}`;
  if (r.weekday) text += `;BYDAY=${r.week ?? ''}${r.weekday}`;
  if (o.end) text += `;UNTIL=${basic(formatUtc(parseDateTime(o.end) - parseOffset(o.from)))}`;
  return text;
}

export interface RenderOptions {
  /** TZURL is this followed by "<zone id>.ics"; no TZURL when absent */
  tzurl?: string | null;
}

/** "1996-03-31T02:00:00" -> "19960331T020000" */
const basic = (value: string): string => value.replace(/[-:]/g, '');

/** "+05:30" -> "+0530", "-04:56:02" -> "-045602" */
const offset = (value: string): string => value.replace(/:/g, '');

/** RFC 5545 line folding: lines over 75 octets continue on lines starting with a space */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(` ${line.slice(i, i + 74)}`);
  return parts.join('\r\n');
}

const lines = (list: string[]): string => list.map(line => `${fold(line)}\r\n`).join('');

/** The VTIMEZONE component for a zone, with CRLF line endings */
export function renderVtimezone(id: string, zone: ZoneEntry, options: RenderOptions = {}): string {
  const out = ['BEGIN:VTIMEZONE', `TZID:${id}`];
  if (options.tzurl) out.push(`TZURL:${options.tzurl}${id}.ics`);
  out.push(`X-LIC-LOCATION:${id}`);
  if (zone.proleptic !== null) out.push(`X-PROLEPTIC-TZNAME:${zone.proleptic}`);
  for (const o of zone.observances) {
    const kind = o.type === 'daylight' ? 'DAYLIGHT' : 'STANDARD';
    out.push(`BEGIN:${kind}`, `TZNAME:${o.name}`, `TZOFFSETFROM:${offset(o.from)}`, `TZOFFSETTO:${offset(o.to)}`, `DTSTART:${basic(o.start)}`);
    if (o.rule) out.push(`RRULE:${rruleText(o)}`);
    out.push(`END:${kind}`);
  }
  out.push('END:VTIMEZONE');
  return lines(out);
}

/** A complete iCalendar file holding the zone's VTIMEZONE */
export function renderVcalendar(id: string, zone: ZoneEntry, tzdb: string, options: RenderOptions = {}): string {
  return lines(['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//sebastiankrupinski/timezones//NONSGML tzdb ${tzdb}//EN`])
    + renderVtimezone(id, zone, options)
    + lines(['END:VCALENDAR']);
}
