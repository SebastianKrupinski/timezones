/**
 * The offset from UTC in force at an instant, computed from a zone's
 * observances: the last change at or before the instant decides it.
 * Mirrors Rule::dayIn(), Observance::lastChange() and Zone::offset() in PHP.
 */
import type { Observance, Rule, ZoneEntry } from './types.ts';

/** The offset in force at an instant */
export interface ZoneOffset {
  /** e.g. "+02:00", "-04:56:02" */
  offset: string;
  /** the same in seconds east of UTC */
  seconds: number;
  /** abbreviation, e.g. "CEST", "+0530" */
  name: string;
  type: 'standard' | 'daylight';
}

/** An observance's times, parsed once */
interface Parsed {
  /** offset before the change, in seconds east of UTC */
  from: number;
  /** first change, UTC epoch seconds */
  start: number;
  /** last change of the rule, UTC epoch seconds; null while in force and for single changes */
  end: number | null;
  /** seconds after local midnight the rule's changes happen */
  timeOfDay: number;
}

const DAY = 86400;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const parsed = new WeakMap<Observance, Parsed>();

/** Seconds east of UTC of an offset such as "+01:00" or "-04:56:02" */
export function parseOffset(value: string): number {
  const match = /^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Bad offset: ${value}`);
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return match[1] === '-' ? -seconds : seconds;
}

/** UTC epoch seconds of a local date-time "1996-10-27T03:00:00", as if it were UTC */
export function parseLocal(value: string): number {
  const match = /^(-?\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Bad date-time: ${value}`);
  const [, y, mo, d, h, mi, s] = match.map(Number) as [number, number, number, number, number, number, number];
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(h, mi, s, 0);
  return date.getTime() / 1000;
}

/** UTC midnight (epoch seconds) of the day the rule falls on in a year; null when it does not fall in that year */
function dayIn(rule: Rule, year: number): number | null {
  const first = Date.UTC(year, rule.month - 1, 1) / 1000;
  const length = new Date(Date.UTC(year, rule.month, 0)).getUTCDate();
  const weekdayOf = (seconds: number): number => new Date(seconds * 1000).getUTCDay();
  if (rule.day !== undefined) return rule.day <= length ? first + (rule.day - 1) * DAY : null;
  const weekday = WEEKDAYS.indexOf(rule.weekday ?? '');
  if (weekday === -1) throw new Error(`Bad rule weekday: ${rule.weekday}`);
  if (rule.days) {
    const [from, to] = rule.days;
    const day = from + ((weekday - weekdayOf(first + (from - 1) * DAY) + 7) % 7);
    return day <= Math.min(to, length) ? first + (day - 1) * DAY : null;
  }
  const week = rule.week ?? 1;
  if (week > 0) return first + (((weekday - weekdayOf(first) + 7) % 7) + (week - 1) * 7) * DAY;
  const last = first + (length - 1) * DAY;
  return last - ((weekdayOf(last) - weekday + 7) % 7) * DAY;
}

function parse(observance: Observance): Parsed {
  let result = parsed.get(observance);
  if (!result) {
    const from = parseOffset(observance.from);
    const local = parseLocal(observance.start);
    result = {
      from,
      start: local - from,
      end: observance.end === undefined ? null : parseLocal(observance.end) - from,
      timeOfDay: ((local % DAY) + DAY) % DAY,
    };
    parsed.set(observance, result);
  }
  return result;
}

/** UTC epoch seconds of the observance's last change at or before an instant; null when it starts later */
function lastChange(observance: Observance, instant: number): number | null {
  const { from, start, end, timeOfDay } = parse(observance);
  if (instant < start) return null;
  const rule = observance.rule;
  if (!rule) return start;
  if (end !== null && instant >= end) return end;
  const year = new Date((instant + from) * 1000).getUTCFullYear();
  for (let y = year + 1; y >= year - 1; y--) {
    const day = dayIn(rule, y);
    if (day === null) continue;
    const change = day + timeOfDay - from;
    if (change <= instant && change >= start) return change;
  }
  return start;
}

/** The observance in force at an instant (UTC epoch seconds): the one with the last change at or before it; null before the first */
export function observanceAt(observances: Observance[], instant: number): Observance | null {
  let latest: Observance | null = null;
  let latestChange = -Infinity;
  for (const observance of observances) {
    const change = lastChange(observance, instant);
    if (change !== null && change > latestChange) {
      latest = observance;
      latestChange = change;
    }
  }
  return latest;
}

/** UTC epoch seconds of an observance's last change; null while its rule is in force */
export function finalChange(observance: Observance): number | null {
  const { start, end } = parse(observance);
  return observance.rule ? end : start;
}

/** The offset in force in a zone at an instant (UTC epoch seconds): that of the last change at or before it, local mean time before the first */
export function zoneOffset(entry: ZoneEntry, instant: number): ZoneOffset {
  const latest = observanceAt(entry.observances, instant);
  if (latest) return { offset: latest.to, seconds: parseOffset(latest.to), name: latest.name, type: latest.type };
  const first = entry.observances[0];
  if (!first) throw new Error('A zone without observances');
  return { offset: first.from, seconds: parseOffset(first.from), name: entry.proleptic ?? first.name, type: 'standard' };
}
