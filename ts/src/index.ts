/**
 * Time zones from the IANA tz database (with CLDR Windows names), from
 * data/timezones.json: look a zone up by any of its names and get its
 * metadata and its history as iCalendar VTIMEZONE observances.
 */
import timezones from '../../data/timezones.json' with { type: 'json' };
import { zoneOffset, type ZoneOffset } from './offsets.ts';
import { renderVtimezone, type VtimezoneOptions } from './vtimezone.ts';
import type { ZoneEntry } from './types.ts';

export type { Observance, Rule, ZoneEntry } from './types.ts';
export type { ZoneOffset } from './offsets.ts';
export type { VtimezoneOptions } from './vtimezone.ts';

/** A zone entry with its canonical id */
export interface Zone extends ZoneEntry {
  id: string;
}

/** Contents of data/timezones.json */
export interface TimezonesData {
  /** IANA tz database release, e.g. "2026f" */
  tzdb: string;
  /** CLDR release the Windows names come from */
  cldr: string;
  zones: Record<string, ZoneEntry>;
  /** Legacy name -> canonical id */
  aliases: Record<string, string>;
  /** Windows name -> canonical id (CLDR default territory) */
  windows: Record<string, string>;
  /** ISO 3166 code -> English name */
  countries: Record<string, string>;
}

/** The raw data, as in data/timezones.json; treat it as read-only */
export const data = timezones as unknown as TimezonesData;

/** IANA tz database release the data was built from, e.g. "2026f" */
export const tzdb: string = data.tzdb;
/** CLDR release the Windows names come from */
export const cldr: string = data.cldr;

/** Every canonical zone id, selectable or not, sorted */
export function allZoneIds(): string[] {
  return Object.keys(data.zones);
}

/** Canonical zone ids pickers offer (see ZoneEntry.selectable), sorted */
export function selectableZoneIds(): string[] {
  return Object.entries(data.zones).filter(([, entry]) => entry.selectable).map(([id]) => id);
}

/** Whether the id is a canonical zone id (not an alias or Windows name) */
export function isZone(id: string): boolean {
  return Object.hasOwn(data.zones, id);
}

let lowercased: Map<string, string> | null = null;

/**
 * The canonical zone id for a zone id, legacy alias (Asia/Calcutta) or
 * Windows name (India Standard Time); case-insensitive. Null when unknown.
 */
export function canonical(name: string): string | null {
  if (typeof name !== 'string' || name === '') return null;
  if (isZone(name)) return name;
  if (Object.hasOwn(data.aliases, name)) return data.aliases[name] ?? null;
  if (Object.hasOwn(data.windows, name)) return data.windows[name] ?? null;
  if (!lowercased) {
    lowercased = new Map();
    for (const [key, id] of [...Object.entries(data.windows), ...Object.entries(data.aliases)]) lowercased.set(key.toLowerCase(), id);
    for (const id of Object.keys(data.zones)) lowercased.set(id.toLowerCase(), id);
  }
  return lowercased.get(name.toLowerCase()) ?? null;
}

/** A zone by any name canonical() accepts; null when unknown */
export function zone(name: string): Zone | null {
  const id = canonical(name);
  const entry = id === null ? undefined : data.zones[id];
  return id === null || !entry ? null : { id, ...entry };
}

/** Legacy name -> canonical zone id */
export function aliases(): Record<string, string> {
  return { ...data.aliases };
}

/** Windows time zone name -> canonical zone id (CLDR default territory) */
export function windowsZones(): Record<string, string> {
  return { ...data.windows };
}

/** ISO 3166 country code -> English name */
export function countries(): Record<string, string> {
  return { ...data.countries };
}

/** Canonical zone ids of a country (ISO 3166 code, case-insensitive) */
export function zonesOfCountry(code: string): string[] {
  const upper = code.toUpperCase();
  return Object.entries(data.zones).filter(([, entry]) => entry.countries.includes(upper)).map(([id]) => id);
}

/**
 * The offset in force in a zone (any name canonical() accepts) at an instant:
 * a Date or epoch milliseconds. Null when the zone is unknown.
 */
export function offset(name: string, instant: Date | number): ZoneOffset | null {
  const id = canonical(name);
  const entry = id === null ? undefined : data.zones[id];
  if (id === null || !entry) return null;
  const milliseconds = instant instanceof Date ? instant.getTime() : instant;
  return zoneOffset(entry, Math.floor(milliseconds / 1000));
}

/**
 * The zone's iCalendar VTIMEZONE component (CRLF line endings, folded), under
 * its canonical id as TZID. With `from`, only what is needed from that instant
 * on: the observance in force then and every later one. Null when the zone is unknown.
 */
export function vtimezone(name: string, options: VtimezoneOptions = {}): string | null {
  const id = canonical(name);
  const entry = id === null ? undefined : data.zones[id];
  return id === null || !entry ? null : renderVtimezone(id, entry, options);
}
