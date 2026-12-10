/**
 * Expands VTIMEZONE observances back into transitions, reading only their
 * text (start and the RRULE text as rendered), so the generator can check that what it
 * wrote reproduces zic's transitions exactly. Supports the RRULE subset the
 * generator writes: FREQ=YEARLY with BYMONTH, optional BYMONTHDAY, optional
 * BYDAY (with or without an ordinal).
 */

import type { Observance } from '../ts/src/types.ts';
import { rruleText } from './ics.ts';
import { DAY, WEEKDAYS, daysFromCivil, daysInMonth, localTime, parseDateTime, parseOffset, weekday } from './calendar.ts';

export interface Expanded {
  /** UTC epoch seconds */
  time: number;
  fromOffset: number;
  offset: number;
  dst: boolean;
  name: string;
}

function parseRrule(rrule: string): { month: number; monthDays: number[] | null; ordinal: number | null; wd: number | null; until: number } {
  const parts = new Map(rrule.split(';').map(part => part.split('=') as [string, string]));
  if (parts.get('FREQ') !== 'YEARLY') throw new Error(`Unsupported RRULE ${rrule}`);
  for (const key of parts.keys()) {
    if (!['FREQ', 'BYMONTH', 'BYMONTHDAY', 'BYDAY', 'UNTIL'].includes(key)) throw new Error(`Unsupported RRULE ${rrule}`);
  }
  const month = Number(parts.get('BYMONTH'));
  const monthDays = parts.get('BYMONTHDAY')?.split(',').map(Number) ?? null;
  const untilText = parts.get('UNTIL');
  const until = untilText ? parseDateTime(untilText.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z')) : Infinity;
  const byDay = parts.get('BYDAY');
  if (!byDay) return { month, monthDays, ordinal: null, wd: null, until };
  const match = /^(-?\d)?([A-Z]{2})$/.exec(byDay);
  const wd = WEEKDAYS.indexOf((match?.[2] ?? '') as (typeof WEEKDAYS)[number]);
  if (!match || wd === -1) throw new Error(`Unsupported BYDAY ${byDay}`);
  return { month, monthDays, ordinal: match[1] ? Number(match[1]) : null, wd, until };
}

/** Local dates (epoch days) a parsed RRULE gives in a year */
function daysInYear(rule: ReturnType<typeof parseRrule>, year: number): number[] {
  const first = daysFromCivil(year, rule.month, 1);
  let days = Array.from({ length: daysInMonth(year, rule.month) }, (_, i) => first + i);
  if (rule.monthDays) days = days.filter(d => rule.monthDays!.includes(d - first + 1));
  if (rule.wd !== null) {
    const all = days.filter(d => weekday(d) === rule.wd);
    if (rule.ordinal === null) days = all;
    else {
      const pick = rule.ordinal > 0 ? all[rule.ordinal - 1] : all[all.length + rule.ordinal];
      days = pick === undefined ? [] : [pick];
    }
  }
  return days;
}

/** Every transition the observances describe up to the end of `untilYear`, ascending */
export function expandObservances(observances: Observance[], untilYear: number): Expanded[] {
  const result: Expanded[] = [];
  for (const o of observances) {
    const fromOffset = parseOffset(o.from);
    const base = { fromOffset, offset: parseOffset(o.to), dst: o.type === 'daylight', name: o.name };
    const startLocal = parseDateTime(o.start);
    const start = startLocal - fromOffset;
    result.push({ ...base, time: start });
    if (o.rule) {
      // the RRULE text as written to the .ics files
      const rule = parseRrule(rruleText(o));
      const until = rule.until;
      const time = localTime(startLocal).time;
      const startYear = localTime(startLocal).year;
      let count = 0;
      for (let year = startYear; year <= untilYear; year++) {
        for (const day of daysInYear(rule, year)) {
          const utc = day * DAY + time - fromOffset;
          if (utc < start || utc > until) continue;
          if (utc === start) count++;
          else result.push({ ...base, time: utc });
        }
      }
      if (count !== 1) throw new Error(`${o.start} is not the first occurrence of ${rruleText(o)}`);
    }
  }
  return result.filter(t => localTime(t.time).year <= untilYear).sort((a, b) => a.time - b.time);
}
