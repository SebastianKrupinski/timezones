/**
 * Turns a zone's transitions (as compiled by zic) into iCalendar VTIMEZONE
 * observances: yearly runs become RRULEs, one-off transitions are gathered
 * observances of their own, and the zone's POSIX rule becomes the open-ended RRULEs
 * at the end.
 */

import type { Observance, Rule } from '../ts/src/types.ts';
import {
  DAY, WEEKDAYS, daysInMonth, floorMod, formatLocal, formatOffset, localTime, minDaysInMonth, weekday,
} from './calendar.ts';
import { posixTransitions, type PosixDate, type PosixRule, type PosixState, type PosixTransition } from './posix.ts';

export interface LocalType {
  /** seconds east of UTC */
  offset: number;
  dst: boolean;
  name: string;
}

export interface Transition {
  /** UTC epoch seconds */
  time: number;
  from: LocalType;
  to: LocalType;
}

/** A yearly recurrence: one occurrence a year, in one month */
interface Pattern {
  month: number;
  /** e.g. "2SU" (second Sunday), "-1SU" (last Sunday), "SU" (with monthDays) */
  byDay: string | null;
  monthDays: number[] | null;
  /** seconds since local midnight */
  time: number;
}

interface Block {
  to: LocalType;
  fromOffset: number;
  /** UTC epoch seconds, ascending */
  occurrences: number[];
  pattern: Pattern | null;
  openEnded: boolean;
}

const range = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, i) => first + i);

const sameType = (a: LocalType, b: LocalType): boolean => a.offset === b.offset && a.dst === b.dst && a.name === b.name;

const patternKey = (p: Pattern): string => `${p.month}|${p.time}|${p.byDay ?? ''}|${p.monthDays?.join(',') ?? ''}`;

/** Weekday rule for the days first..last of a month, in its shortest form */
function weekdayPattern(month: number, time: number, wd: number, first: number, last: number): Pattern {
  const code = WEEKDAYS[wd] ?? 'SU';
  if (last - first === 6 && first % 7 === 1 && last <= 28) return { month, time, byDay: `${(first + 6) / 7}${code}`, monthDays: null };
  if (last - first === 6 && month !== 2 && last === minDaysInMonth(month)) return { month, time, byDay: `-1${code}`, monthDays: null };
  return { month, time, byDay: code, monthDays: range(first, last) };
}

/**
 * Every yearly pattern a transition's local date fits, most natural first:
 * nth weekday, last weekday, fixed day, weekday on or after a day.
 * Each pattern yields exactly one date in every year.
 */
function candidates(local: ReturnType<typeof localTime>): Pattern[] {
  const { year, month, day, time } = local;
  const wd = weekday(local.days);
  const code = WEEKDAYS[wd] ?? 'SU';
  const minDays = minDaysInMonth(month);
  const result: Pattern[] = [];
  if (day <= 28) result.push({ month, time, byDay: `${Math.ceil(day / 7)}${code}`, monthDays: null });
  if (month !== 2 && day > daysInMonth(year, month) - 7) result.push({ month, time, byDay: `-1${code}`, monthDays: null });
  if (day <= minDays) result.push({ month, time, byDay: null, monthDays: [day] });
  for (let first = Math.max(1, day - 6); first <= day && first + 6 <= minDays; first++) {
    const pattern = weekdayPattern(month, time, wd, first, first + 6);
    if (pattern.monthDays) result.push(pattern);
  }
  return result;
}

/** History: runs in consecutive years become RRULEs (per local time type), every other change an observance of its own */
function historyBlocks(transitions: Transition[]): Block[] {
  const groups = new Map<string, Transition[]>();
  for (const t of transitions) {
    const key = `${t.to.offset}|${t.to.dst}|${t.to.name}|${t.from.offset}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const blocks: Block[] = [];
  for (const group of groups.values()) {
    const locals = group.map(t => localTime(t.time + t.from.offset));
    let i = 0;
    while (i < group.length) {
      let patterns = candidates(locals[i]!);
      let j = i + 1;
      while (j < group.length && locals[j]!.year === locals[j - 1]!.year + 1) {
        const next = new Set(candidates(locals[j]!).map(patternKey));
        const shared = patterns.filter(p => next.has(patternKey(p)));
        if (shared.length === 0) break;
        patterns = shared;
        j++;
      }
      if (j - i >= 2) {
        const first = group[i]!;
        blocks.push({
          to: first.to, fromOffset: first.from.offset, pattern: patterns[0]!, openEnded: false,
          occurrences: group.slice(i, j).map(t => t.time),
        });
      } else {
        const single = group[i]!;
        blocks.push({ to: single.to, fromOffset: single.from.offset, pattern: null, openEnded: false, occurrences: [single.time] });
        j = i + 1;
      }
      i = j;
    }
  }
  return blocks;
}

/**
 * The RRULE pattern(s) for a POSIX rule date. A transition time outside
 * 0-24h moves the date (Israel's "M3.4.4/26" is the Friday after the fourth
 * Thursday); when that can cross into another month (Egypt's "M10.5.4/24",
 * the day after the last Thursday of October, is sometimes 1 November) the
 * date takes two patterns, one per month, each matching in some years.
 */
function posixPatterns(date: PosixDate): Pattern[] {
  if (date.kind !== 'M') throw new Error(`POSIX dates of kind ${date.kind} are not supported`);
  const shift = Math.floor(date.time / DAY);
  const time = date.time - shift * DAY;
  const wd = floorMod(date.day + shift, 7);
  const { month } = date;
  if (date.week === 5 && shift === 0) return [{ month, time, byDay: `-1${WEEKDAYS[wd] ?? 'SU'}`, monthDays: null }];
  if (month === 2) throw new Error('POSIX dates in February with a day shift are not supported');
  const days = minDaysInMonth(month);
  const first = (date.week === 5 ? days - 6 : (date.week - 1) * 7 + 1) + shift;
  const last = first + 6;
  if (first >= 1 && last <= days) return [weekdayPattern(month, time, wd, first, last)];
  if (last > days) {
    if (month === 12 || first > days) throw new Error('POSIX date crosses the year');
    return [weekdayPattern(month, time, wd, first, days), weekdayPattern(month + 1, time, wd, 1, last - days)];
  }
  if (month === 1 || month === 3 || last < 1) throw new Error('POSIX date crosses into a short month or the year');
  const previous = minDaysInMonth(month - 1);
  return [weekdayPattern(month - 1, time, wd, previous + first, previous), weekdayPattern(month, time, wd, 1, last)];
}

const stateType = (state: PosixState): LocalType => ({ offset: state.offset, dst: state.dst, name: state.name });

/** Whether a local date matches a pattern */
function matches(pattern: Pattern, seconds: number): boolean {
  const local = localTime(seconds);
  if (local.month !== pattern.month || local.time !== pattern.time) return false;
  if (pattern.monthDays && !pattern.monthDays.includes(local.day)) return false;
  return true;
}

/**
 * Open-ended blocks for the POSIX rule, starting at the transition at
 * index `start` (the first one from which every transition follows the rule).
 */
function ruleBlocks(rule: PosixRule, transitions: Transition[], start: number): Block[] {
  const blocks: Block[] = [];
  const from = transitions[start]!;
  const firstYear = localTime(from.time).year - 1;
  for (const date of [rule.daylight!.start, rule.daylight!.end]) {
    for (const pattern of posixPatterns(date)) {
      // first occurrence of this pattern at or after the start (a Gregorian cycle always has one)
      let first: PosixTransition | null = null;
      for (let year = firstYear; year < firstYear + 401 && !first; year++) {
        for (const t of posixTransitions(rule, year)) {
          if (t.date === date && t.time >= from.time && matches(pattern, t.time + t.from.offset)) {
            first = t;
            break;
          }
        }
      }
      if (!first) continue;
      blocks.push({ to: stateType(first.to), fromOffset: first.from.offset, occurrences: [first.time], pattern, openEnded: true });
    }
  }
  return blocks;
}

/**
 * Index of the first transition from which all of them follow the POSIX rule
 * (the explicit transitions run to 2037, the rule takes over seamlessly).
 */
function ruleStart(rule: PosixRule, transitions: Transition[]): number {
  if (!rule.daylight || transitions.length === 0) return transitions.length;
  const firstYear = localTime(transitions[0]!.time).year - 1;
  const lastYear = localTime(transitions.at(-1)!.time).year + 1;
  const predicted = new Map<number, PosixTransition>();
  for (let year = firstYear; year <= lastYear; year++) {
    for (const t of posixTransitions(rule, year)) predicted.set(t.time, t);
  }
  const times = [...predicted.keys()].sort((a, b) => a - b);
  const position = new Map(times.map((time, i) => [time, i]));
  let start = transitions.length;
  while (start > 0) {
    const t = transitions[start - 1]!;
    const p = predicted.get(t.time);
    if (!p || !sameType(t.to, stateType(p.to)) || t.from.offset !== p.from.offset) break;
    // no rule transition may be skipped (Cuba stayed on daylight time 2004-2006)
    if (start < transitions.length && position.get(t.time)! + 1 !== position.get(transitions[start]!.time)) break;
    start--;
  }
  if (start === transitions.length) throw new Error(`Transitions do not end in the POSIX rule ${rule.text}`);
  return start;
}

function toObservance(block: Block): Observance {
  const local = (time: number): string => formatLocal(time + block.fromOffset);
  const observance: Observance = {
    type: block.to.dst ? 'daylight' : 'standard',
    name: block.to.name,
    from: formatOffset(block.fromOffset),
    to: formatOffset(block.to.offset),
    start: local(block.occurrences[0]!),
  };
  if (block.pattern && !block.openEnded) observance.end = local(block.occurrences.at(-1)!);
  if (block.pattern) {
    const { month, byDay, monthDays } = block.pattern;
    const rule: Rule = { month };
    const ordinal = byDay ? /^(-?\d)?([A-Z]{2})$/.exec(byDay) : null;
    if (ordinal?.[1]) rule.week = Number(ordinal[1]);
    if (ordinal?.[2]) rule.weekday = ordinal[2];
    if (monthDays && !byDay) rule.day = monthDays[0]!;
    if (monthDays && byDay) rule.days = [monthDays[0]!, monthDays.at(-1)!];
    observance.rule = rule;
  }
  return observance;
}

/**
 * VTIMEZONE observances for a zone.
 * @param initial the local time type before the first transition
 * @param transitions explicit transitions, ascending, without no-op ones
 * @param rule the POSIX rule after the last transition
 */
export function buildObservances(initial: LocalType, transitions: Transition[], rule: PosixRule | null): Observance[] {
  if (transitions.length === 0) {
    if (rule?.daylight) throw new Error(`Zone with a DST rule (${rule.text}) but no transitions`);
    // RFC 5545 needs at least one observance: the type in effect since 1970
    return [toObservance({ to: initial, fromOffset: initial.offset, occurrences: [-initial.offset], pattern: null, openEnded: false })];
  }
  const start = rule ? ruleStart(rule, transitions) : transitions.length;
  const blocks = [
    ...historyBlocks(transitions.slice(0, start)),
    ...(rule && start < transitions.length ? ruleBlocks(rule, transitions, start) : []),
  ];
  return blocks.sort((a, b) => a.occurrences[0]! - b.occurrences[0]!).map(toObservance);
}
