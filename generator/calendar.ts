/**
 * Proleptic Gregorian calendar maths on epoch days (days since 1970-01-01),
 * after H. Hinnant's algorithms.
 */

export const DAY = 86400;

/** iCalendar weekday codes; index 0 = Sunday */
export const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

export const floorMod = (a: number, b: number): number => ((a % b) + b) % b;

export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(days: number): [year: number, month: number, day: number] {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (month <= 2 ? 1 : 0), month, day];
}

export const isLeapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const daysInMonth = (year: number, month: number): number =>
  month === 2 && isLeapYear(year) ? 29 : (MONTH_DAYS[month - 1] ?? 31);

/** Days the month has in every year (February: 28) */
export const minDaysInMonth = (month: number): number => MONTH_DAYS[month - 1] ?? 31;

/** 0 = Sunday; 1970-01-01 was a Thursday */
export const weekday = (days: number): number => floorMod(days + 4, 7);

export interface LocalTime {
  year: number;
  month: number;
  day: number;
  /** epoch day */
  days: number;
  /** seconds since local midnight */
  time: number;
}

/** Calendar fields of a local time given as seconds since the epoch (in local time) */
export function localTime(seconds: number): LocalTime {
  const days = Math.floor(seconds / DAY);
  const [year, month, day] = civilFromDays(days);
  return { year, month, day, days, time: seconds - days * DAY };
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

/** "1918-03-31T02:00:00" for a local time in epoch seconds */
export function formatLocal(seconds: number): string {
  const { year, month, day, time } = localTime(seconds);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(Math.floor(time / 3600))}:${pad(Math.floor(time / 60) % 60)}:${pad(time % 60)}`;
}

/** "1920-03-28T07:00:00Z" for a UTC instant in epoch seconds */
export const formatUtc = (seconds: number): string => `${formatLocal(seconds)}Z`;

/** Epoch seconds of "1918-03-31T02:00:00" (local) or "1920-03-28T07:00:00Z" (UTC) */
export function parseDateTime(value: string): number {
  const match = /^(-?\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z?$/.exec(value);
  if (!match) throw new Error(`Bad date-time: ${value}`);
  const [, y, mo, d, h, mi, s] = match.map(Number) as [number, number, number, number, number, number, number];
  return daysFromCivil(y, mo, d) * DAY + h * 3600 + mi * 60 + s;
}

/** "+01:00", "-04:56:02" for an offset in seconds east of UTC */
export function formatOffset(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+';
  const value = Math.abs(seconds);
  const hms = `${pad(Math.floor(value / 3600))}:${pad(Math.floor(value / 60) % 60)}`;
  return `${sign}${hms}${value % 60 ? `:${pad(value % 60)}` : ''}`;
}

export function parseOffset(value: string): number {
  const match = /^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Bad offset: ${value}`);
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return match[1] === '-' ? -seconds : seconds;
}
