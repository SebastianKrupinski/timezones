/**
 * Types of data/timezones.json (and data/timezones.php): every zone's
 * history as iCalendar VTIMEZONE observances.
 */

/** One STANDARD or DAYLIGHT block of a VTIMEZONE */
export interface Observance {
  type: 'standard' | 'daylight';
  /** TZNAME, e.g. "CEST", "+0530" */
  name: string;
  /** TZOFFSETFROM: offset before the change, e.g. "+01:00", "-04:56:02" */
  from: string;
  /** TZOFFSETTO: offset after the change */
  to: string;
  /** DTSTART: first change, in local time before it (offset `from`), e.g. "1996-03-31T02:00:00" */
  start: string;
  /** UNTIL: last change of the `rule`, in local time like `start`; absent while the rule is in force and for one-off changes */
  end?: string;
  /** RRULE: the change repeats every year from `start` (to `end`); absent for one-off changes */
  rule?: Rule;
}

/**
 * An RRULE: a yearly repetition (FREQ=YEARLY), always in one month, at the time of
 * day of the observance's start. The day is given one of three ways:
 *
 *   {month: 3, week: 2, weekday: "SU"}         second Sunday (week -1: the last one)
 *   {month: 4, day: 1}                         1 April
 *   {month: 3, weekday: "SU", days: [8, 14]}   the Sunday falling on the 8th to 14th
 */
export interface Rule {
  /** 1-12 (BYMONTH) */
  month: number;
  /** 1-4, or -1 for the last (BYDAY ordinal); with `weekday` */
  week?: number;
  /** "SU", "MO", "TU", "WE", "TH", "FR" or "SA" (BYDAY) */
  weekday?: string;
  /** day of the month (BYMONTHDAY) */
  day?: number;
  /** [first, last] days of the month the weekday falls on (BYMONTHDAY first..last); with `weekday` */
  days?: [number, number];
}

/** An entry of "zones" in timezones.json */
export interface ZoneEntry {
  /** ISO 3166 codes; empty for zones like Etc/UTC */
  countries: string[];
  /** [latitude, longitude] of the principal location */
  coordinates: [number, number] | null;
  /** e.g. "most of Spain"; often empty */
  comment: string;
  /** Whether pickers offer it: false for Etc/GMT±N, EST5EDT and the like; still a valid zone */
  selectable: boolean;
  /** Abbreviation in use before the first observance (X-PROLEPTIC-TZNAME), usually "LMT" */
  proleptic: string | null;
  observances: Observance[];
}
