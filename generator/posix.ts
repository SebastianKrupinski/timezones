/**
 * POSIX TZ rules (the TZif footer, RFC 8536 section 3.3), e.g.
 * "CET-1CEST,M3.5.0,M10.5.0/3": the rule a zone follows after its last
 * explicit transition.
 */

import { DAY, daysFromCivil, floorMod, isLeapYear, weekday } from './calendar.ts';

export interface PosixState {
  name: string;
  /** seconds east of UTC */
  offset: number;
  dst: boolean;
}

/** A transition date; time is local time (in the offset in effect before the transition), in seconds */
export type PosixDate =
  | { kind: 'M'; month: number; week: number; day: number; time: number }
  | { kind: 'J'; day: number; time: number }
  | { kind: 'N'; day: number; time: number };

export interface PosixRule {
  text: string;
  standard: PosixState;
  /** null when the zone has no daylight saving time */
  daylight: { state: PosixState; start: PosixDate; end: PosixDate } | null;
}

export interface PosixTransition {
  /** UTC epoch seconds */
  time: number;
  from: PosixState;
  to: PosixState;
  date: PosixDate;
}

class Parser {
  pos = 0;
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  fail(): never {
    throw new Error(`Invalid POSIX TZ rule: ${this.text}`);
  }

  peek(): string | undefined {
    return this.text[this.pos];
  }

  done(): boolean {
    return this.pos >= this.text.length;
  }

  name(): string {
    if (this.peek() === '<') {
      const end = this.text.indexOf('>', this.pos);
      if (end === -1) this.fail();
      const value = this.text.slice(this.pos + 1, end);
      this.pos = end + 1;
      return value;
    }
    const match = /^[A-Za-z]{3,}/.exec(this.text.slice(this.pos));
    if (!match) this.fail();
    this.pos += match[0].length;
    return match[0];
  }

  /** [+-]hh[:mm[:ss]] in seconds */
  duration(): number {
    const match = /^([+-]?)(\d{1,3})(?::(\d{2}))?(?::(\d{2}))?/.exec(this.text.slice(this.pos));
    if (!match) this.fail();
    this.pos += match[0].length;
    const seconds = Number(match[2]) * 3600 + Number(match[3] ?? 0) * 60 + Number(match[4] ?? 0);
    return match[1] === '-' ? -seconds : seconds;
  }

  date(): PosixDate {
    const rest = this.text.slice(this.pos);
    let match: RegExpExecArray | null;
    let date: PosixDate;
    if ((match = /^M(\d{1,2})\.(\d)\.(\d)/.exec(rest))) {
      date = { kind: 'M', month: Number(match[1]), week: Number(match[2]), day: Number(match[3]), time: 7200 };
    } else if ((match = /^J(\d{1,3})/.exec(rest))) {
      date = { kind: 'J', day: Number(match[1]), time: 7200 };
    } else if ((match = /^(\d{1,3})/.exec(rest))) {
      date = { kind: 'N', day: Number(match[1]), time: 7200 };
    } else {
      this.fail();
    }
    this.pos += match[0].length;
    if (this.peek() === '/') {
      this.pos++;
      date.time = this.duration();
    }
    return date;
  }
}

export function parsePosix(text: string): PosixRule {
  const parser = new Parser(text);
  // POSIX offsets count west of Greenwich as positive; store UT offsets
  // (subtracting from 0 avoids -0 for "UTC0")
  const standard: PosixState = { name: parser.name(), offset: 0 - parser.duration(), dst: false };
  let daylight: PosixRule['daylight'] = null;
  if (!parser.done()) {
    const name = parser.name();
    const offset = !parser.done() && parser.peek() !== ',' ? 0 - parser.duration() : standard.offset + 3600;
    let start: PosixDate;
    let end: PosixDate;
    if (parser.peek() === ',') {
      parser.pos++;
      start = parser.date();
      if (parser.peek() !== ',') parser.fail();
      parser.pos++;
      end = parser.date();
    } else {
      // POSIX default (US rules)
      start = { kind: 'M', month: 3, week: 2, day: 0, time: 7200 };
      end = { kind: 'M', month: 11, week: 1, day: 0, time: 7200 };
    }
    daylight = { state: { name, offset, dst: true }, start, end };
  }
  if (!parser.done()) parser.fail();
  return { text, standard, daylight };
}

/** Epoch day of a rule date in a year (before its time of day is added) */
export function ruleDay(year: number, date: PosixDate): number {
  const jan1 = daysFromCivil(year, 1, 1);
  if (date.kind === 'J') return jan1 + date.day - 1 + (isLeapYear(year) && date.day >= 60 ? 1 : 0);
  if (date.kind === 'N') return jan1 + date.day;
  const first = daysFromCivil(year, date.month, 1);
  const next = date.month === 12 ? daysFromCivil(year + 1, 1, 1) : daysFromCivil(year, date.month + 1, 1);
  let day = first + floorMod(date.day - weekday(first), 7) + (date.week - 1) * 7;
  while (day >= next) day -= 7;
  return day;
}

/** The transitions the rule makes in a year, in time order */
export function posixTransitions(rule: PosixRule, year: number): PosixTransition[] {
  if (!rule.daylight) return [];
  const { state, start, end } = rule.daylight;
  const transitions: PosixTransition[] = [
    { time: ruleDay(year, start) * DAY + start.time - rule.standard.offset, from: rule.standard, to: state, date: start },
    { time: ruleDay(year, end) * DAY + end.time - state.offset, from: state, to: rule.standard, date: end },
  ];
  return transitions.sort((a, b) => a.time - b.time);
}
