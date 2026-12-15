#!/usr/bin/env node
/**
 * Builds the time zone data from the IANA tz database and CLDR releases
 * pinned in generator/sources.json:
 *
 *   data/timezones.json   every zone as readable VTIMEZONE observances, plus
 *                         legacy aliases, Windows names and countries
 *   data/timezones.php    the same data as a PHP array (OPcache-friendly)
 *   data/zones/<Zone>.ics   one iCalendar VTIMEZONE file per zone
 *
 *   node generator/build.ts            write the files
 *   node generator/build.ts --check    exit 1 if they differ from a fresh build
 *   node generator/build.ts --latest   first move sources.json (and the package
 *                                      version) to the latest upstream releases
 *
 * Needs make, a C compiler and tar: IANA's own zic is built from the release
 * and compiles the zones, with backzone (zones that differ only before 1970
 * keep their own history instead of becoming links) and in rearguard form
 * (daylight saving time is always the higher offset, as calendar software
 * expects). Every zone's observances are expanded again and checked against
 * zic's transitions through 2037 and its POSIX rule through 2200.
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ZoneEntry } from '../ts/src/types.ts';
import { renderVcalendar } from './ics.ts';
import { localTime } from './calendar.ts';
import { expandObservances, type Expanded } from './expand.ts';
import { toJson, toPhp, type Json } from './format.ts';
import { buildObservances, type LocalType, type Transition } from './observances.ts';
import { parsePosix, posixTransitions, type PosixRule } from './posix.ts';
import { parseTzif } from './tzif.ts';

interface SourceFile {
  url: string;
  sha512: string;
}

interface Sources {
  tzdb: { version: string; files: { tzdata: SourceFile; tzcode: SourceFile } };
  cldr: { version: string; files: { windowsZones: SourceFile } };
}

interface ZoneMetadata {
  countries: string[];
  coordinates: [number, number] | null;
  comment: string;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, '.cache');
const sourcesFile = path.join(root, 'generator/sources.json');
const packageFile = path.join(root, 'package.json');
const jsonFile = 'data/timezones.json';
const phpFile = 'data/timezones.php';
const icsDir = 'data/zones';

/** Where the .ics files are served from: TZURL is this followed by "<zone id>.ics" */
const TZURL = 'https://raw.githubusercontent.com/SebastianKrupinski/timezones/main/data/zones/';

/** Checked against zic's POSIX rule up to the end of this year */
const VERIFY_UNTIL = 2200;

const EXCLUDED_ZONES = new Set(['Factory']);
/** Zones without a country that pickers still offer */
const SELECTABLE_WITHOUT_COUNTRY = new Set(['Etc/UTC']);

const readSources = (): Sources => JSON.parse(readFileSync(sourcesFile, 'utf8')) as Sources;

// ---------------------------------------------------------------------------
// Sources

async function download(url: string, init?: RequestInit): Promise<Buffer> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${response.status} fetching ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

const sha512 = (bytes: Buffer): string => createHash('sha512').update(bytes).digest('hex');

async function fetchVerified(name: string, source: SourceFile): Promise<string> {
  mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, path.basename(new URL(source.url).pathname));
  if (!existsSync(file)) writeFileSync(file, await download(source.url));
  if (sha512(readFileSync(file)) !== source.sha512) {
    rmSync(file);
    throw new Error(`${name}: checksum mismatch for ${source.url}`);
  }
  return file;
}

/** Downloads a file into the cache and returns its checksum */
async function cacheAndHash(url: string): Promise<string> {
  mkdirSync(cacheDir, { recursive: true });
  const bytes = await download(url);
  writeFileSync(path.join(cacheDir, path.basename(new URL(url).pathname)), bytes);
  return sha512(bytes);
}

/** Package version for a tz release: 2026f -> 2026.6.0 */
function packageVersion(tzdb: string): string {
  const match = /^(\d{4})([a-z])$/.exec(tzdb);
  if (!match?.[1] || !match[2]) throw new Error(`Unexpected tzdb version ${tzdb}`);
  return `${match[1]}.${match[2].charCodeAt(0) - 96}.0`;
}

/**
 * Point sources.json at the latest IANA and CLDR releases with fresh
 * checksums, and move the package version along. Returns what changed.
 */
async function updateSources(): Promise<string[]> {
  const sources = readSources();
  const changes: string[] = [];

  const tzdb = (await download('https://data.iana.org/time-zones/tzdb/version')).toString('utf8').trim();
  if (tzdb !== sources.tzdb.version) {
    const tzdata = `https://data.iana.org/time-zones/releases/tzdata${tzdb}.tar.gz`;
    const tzcode = `https://data.iana.org/time-zones/releases/tzcode${tzdb}.tar.gz`;
    sources.tzdb = {
      version: tzdb,
      files: {
        tzdata: { url: tzdata, sha512: await cacheAndHash(tzdata) },
        tzcode: { url: tzcode, sha512: await cacheAndHash(tzcode) },
      },
    };
    changes.push(`tzdb ${tzdb}`);
  }

  const release = JSON.parse((await download('https://api.github.com/repos/unicode-org/cldr/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
  })).toString('utf8')) as { tag_name: string };
  const cldr = release.tag_name.replace(/^release-/, '');
  if (cldr !== sources.cldr.version) {
    const windowsZones = `https://raw.githubusercontent.com/unicode-org/cldr/release-${cldr}/common/supplemental/windowsZones.xml`;
    // the file name is the same in every release: download it fresh
    sources.cldr = { version: cldr, files: { windowsZones: { url: windowsZones, sha512: sha512(await download(windowsZones)) } } };
    rmSync(path.join(cacheDir, 'windowsZones.xml'), { force: true });
    changes.push(`CLDR ${cldr}`);
  }

  if (changes.length) {
    writeFileSync(sourcesFile, JSON.stringify(sources, null, 2) + '\n');
    // a new tz release sets the version; a CLDR-only change bumps the patch
    const pkg = JSON.parse(readFileSync(packageFile, 'utf8')) as { version: string };
    const base = packageVersion(sources.tzdb.version);
    const [major, minor, patch] = pkg.version.split('.');
    pkg.version = base === `${major}.${minor}.0` ? `${major}.${minor}.${Number(patch) + 1}` : base;
    writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n');
  }
  return changes;
}

function compileTzdb(tzdataArchive: string, tzcodeArchive: string): { work: string; out: string } {
  const work = mkdtempSync(path.join(tmpdir(), 'timezones-'));
  execFileSync('tar', ['-xzf', tzdataArchive, '-C', work]);
  execFileSync('tar', ['-xzf', tzcodeArchive, '-C', work]);
  execFileSync('make', ['-s', '-C', work, 'DATAFORM=rearguard', 'PACKRATDATA=backzone', 'PACKRATLIST=zone.tab', 'zic', 'tzdata.zi'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const out = path.join(work, 'out');
  // fat: explicit transitions through 2037, then the POSIX rule
  execFileSync(path.join(work, 'zic'), ['-b', 'fat', '-d', out, path.join(work, 'tzdata.zi')]);
  return { work, out };
}

// ---------------------------------------------------------------------------
// Parsers

function parseZi(text: string): { zones: string[]; links: Map<string, string> } {
  const zones: string[] = [];
  const links = new Map<string, string>();
  for (const line of text.split('\n')) {
    const fields = line.split(/\s+/);
    if (fields[0] === 'Z' && fields[1]) zones.push(fields[1]);
    else if (fields[0] === 'L' && fields[1] && fields[2]) links.set(fields[2], fields[1]);
  }
  return { zones, links };
}

function tabLines(text: string): string[][] {
  return text.split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split('\t'));
}

/** ISO 6709 "+DDMM[SS]+DDDMM[SS]" to [latitude, longitude] in decimal degrees */
function parseCoordinates(value: string): [number, number] {
  const match = /^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/.exec(value);
  if (!match) throw new Error(`Bad coordinates: ${value}`);
  const degrees = (sign: string | undefined, d: string | undefined, m: string | undefined, s: string | undefined): number => {
    const result = Number(d) + Number(m) / 60 + Number(s ?? 0) / 3600;
    return Math.round((sign === '-' ? -result : result) * 10000) / 10000;
  };
  return [degrees(match[1], match[2], match[3], match[4]), degrees(match[5], match[6], match[7], match[8])];
}

/**
 * zone.tab (one country per line, matches the backzone build) with zone1970.tab as fallback;
 * rows of linked ids are kept under the link and folded into their zone by the caller
 */
function parseZoneMetadata(zoneTab: string, zone1970Tab: string): Map<string, ZoneMetadata> {
  const metadata = new Map<string, ZoneMetadata>();
  for (const [codes = '', coordinates = '', id = '', comment = ''] of tabLines(zone1970Tab)) {
    metadata.set(id, { countries: codes.split(','), coordinates: parseCoordinates(coordinates), comment });
  }
  for (const [code = '', coordinates = '', id = '', comment = ''] of tabLines(zoneTab)) {
    metadata.set(id, { countries: [code], coordinates: parseCoordinates(coordinates), comment });
  }
  return metadata;
}

function parseCountries(text: string): Record<string, string> {
  return Object.fromEntries(tabLines(text).map(([code = '', name = '']) => [code, name]));
}

/** CLDR windowsZones.xml: Windows name -> IANA id for the default territory (001) */
function parseWindowsZones(xml: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [element] of xml.matchAll(/<mapZone\b[^>]*>/g)) {
    const attribute = (name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(element)?.[1];
    const other = attribute('other');
    const type = attribute('type');
    if (attribute('territory') === '001' && other && type) map[other.replaceAll('&amp;', '&')] = type;
  }
  return map;
}

// ---------------------------------------------------------------------------
// Zones

/** A zone's history from its compiled TZif file */
function zoneHistory(id: string, bytes: Uint8Array): { proleptic: string | null; observances: ZoneEntry['observances'] } {
  const tzif = parseTzif(bytes);
  const types: LocalType[] = tzif.types.map(([offset, dst, name]) => ({ offset, dst, name }));
  const initial = types[0];
  if (!initial) throw new Error(`${id}: no local time types`);

  const transitions: Transition[] = [];
  let current = initial;
  for (const [time, index] of tzif.transitions) {
    const to = types[index];
    if (!to) throw new Error(`${id}: bad type index ${index}`);
    if (to.offset === current.offset && to.dst === current.dst && to.name === current.name) continue;
    transitions.push({ time, from: current, to });
    current = to;
  }

  const rule = tzif.footer ? parsePosix(tzif.footer) : null;
  const observances = buildObservances(initial, transitions, rule);
  verify(id, transitions, rule, observances);
  return { proleptic: transitions.length ? initial.name : null, observances };
}

/** The observances, expanded again, must give exactly zic's transitions and then the POSIX rule's */
function verify(id: string, transitions: Transition[], rule: PosixRule | null, observances: ZoneEntry['observances']): void {
  if (transitions.length === 0) return;
  const expected = transitions.map(t => ({ time: t.time, fromOffset: t.from.offset, offset: t.to.offset, dst: t.to.dst, name: t.to.name }));
  const last = transitions.at(-1)!.time;
  if (rule) {
    for (let year = localTime(last).year; year <= VERIFY_UNTIL; year++) {
      for (const t of posixTransitions(rule, year)) {
        if (t.time > last && localTime(t.time).year <= VERIFY_UNTIL) {
          expected.push({ time: t.time, fromOffset: t.from.offset, offset: t.to.offset, dst: t.to.dst, name: t.to.name });
        }
      }
    }
  }
  const actual = expandObservances(observances, VERIFY_UNTIL);
  const show = (t: Expanded | undefined): string => (t ? `${t.time} ${t.fromOffset}->${t.offset} ${t.dst ? 'DST' : 'STD'} ${t.name}` : 'nothing');
  const length = Math.max(expected.length, actual.length);
  for (let i = 0; i < length; i++) {
    const a = show(actual[i]);
    const e = show(expected[i]);
    if (a !== e) throw new Error(`${id}: observances do not reproduce transition ${i}: expected ${e}, got ${a}`);
  }
}

// ---------------------------------------------------------------------------

interface Output {
  files: Map<string, string>;
  summary: string;
}

const byName = ([a]: [string, unknown], [b]: [string, unknown]): number => (a < b ? -1 : a > b ? 1 : 0);

async function build(): Promise<Output> {
  const sources = readSources();
  const tzdata = await fetchVerified('tzdata', sources.tzdb.files.tzdata);
  const tzcode = await fetchVerified('tzcode', sources.tzdb.files.tzcode);
  const windowsXml = readFileSync(await fetchVerified('windowsZones', sources.cldr.files.windowsZones), 'utf8');

  const { work, out } = compileTzdb(tzdata, tzcode);
  try {
    const read = (name: string): string => readFileSync(path.join(work, name), 'utf8');
    const version = read('version').trim();
    if (version !== sources.tzdb.version) throw new Error(`tzdb version ${version} does not match sources.json (${sources.tzdb.version})`);

    const { zones, links } = parseZi(read('tzdata.zi'));
    const zoneIds = zones.filter(id => !EXCLUDED_ZONES.has(id)).sort();
    const zoneSet = new Set(zoneIds);
    const metadata = parseZoneMetadata(read('zone.tab'), read('zone1970.tab'));

    const canonical = (name: string): string | null => {
      const seen = new Set<string>();
      let current = name;
      while (links.has(current) && !seen.has(current)) {
        seen.add(current);
        current = links.get(current) ?? current;
      }
      return zoneSet.has(current) ? current : null;
    };

    const aliases: [string, string][] = [];
    for (const name of links.keys()) {
      const target = canonical(name);
      if (target) aliases.push([name, target]);
    }

    for (const [id, info] of metadata) {
      if (zoneSet.has(id)) continue;
      const target = canonical(id);
      if (!target) continue;
      const entry = metadata.get(target);
      if (entry) entry.countries = [...new Set([...entry.countries, ...info.countries])];
      else metadata.set(target, { countries: [...info.countries], coordinates: null, comment: '' });
    }

    const windows: [string, string][] = [];
    for (const [name, id] of Object.entries(parseWindowsZones(windowsXml))) {
      const target = zoneSet.has(id) ? id : canonical(id);
      if (!target) throw new Error(`Windows zone ${name} maps to unknown ${id}`);
      windows.push([name, target]);
    }

    const entries: Record<string, ZoneEntry> = {};
    for (const id of zoneIds) {
      const info = metadata.get(id) ?? { countries: [], coordinates: null, comment: '' };
      const history = zoneHistory(id, readFileSync(path.join(out, id)));
      entries[id] = {
        countries: info.countries,
        coordinates: info.coordinates,
        comment: info.comment,
        selectable: info.countries.length > 0 || SELECTABLE_WITHOUT_COUNTRY.has(id),
        proleptic: history.proleptic,
        observances: history.observances,
      };
    }

    const data = {
      tzdb: version,
      cldr: sources.cldr.version,
      zones: entries,
      aliases: Object.fromEntries(aliases.sort(byName)),
      windows: Object.fromEntries(windows.sort(byName)),
      countries: parseCountries(read('iso3166.tab')),
    };
    const json = data as unknown as Json;

    const files = new Map<string, string>([
      [jsonFile, toJson(json)],
      [phpFile, toPhp(json, `Generated by generator/build.ts from tzdb ${version} and CLDR ${sources.cldr.version}: do not edit.`)],
    ]);
    for (const [id, entry] of Object.entries(entries)) {
      files.set(`${icsDir}/${id}.ics`, renderVcalendar(id, entry, version, { tzurl: TZURL }));
    }
    const observances = Object.values(entries).reduce((sum, entry) => sum + entry.observances.length, 0);
    return {
      files,
      summary: `tzdb ${version}, CLDR ${sources.cldr.version}: ${zoneIds.length} zones (${observances} observances), ${aliases.length} aliases, ${windows.length} Windows names`,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Files under data/zones/ now, relative to the root */
function existingIcsFiles(): string[] {
  const dir = path.join(root, icsDir);
  if (!existsSync(dir)) return [];
  return (readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

// ---------------------------------------------------------------------------

const args = new Set(process.argv.slice(2));

if (args.has('--latest')) {
  const changes = await updateSources();
  console.log(changes.length ? `Updated sources: ${changes.join(', ')}` : 'Sources are current');
}

const { files, summary } = await build();
const stale = existingIcsFiles().filter(file => !files.has(file));
const changed = [...files].filter(([file, text]) => {
  const full = path.join(root, file);
  return !existsSync(full) || readFileSync(full, 'utf8') !== text;
}).map(([file]) => file);

if (args.has('--check')) {
  if (changed.length || stale.length) {
    for (const file of [...changed, ...stale].slice(0, 20)) console.error(`  ${file}`);
    console.error(`${changed.length + stale.length} generated files are out of date: run node generator/build.ts`);
    process.exit(1);
  }
  console.log(`Generated files match the pinned sources (${summary})`);
} else {
  for (const file of changed) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, files.get(file)!);
  }
  for (const file of stale) rmSync(path.join(root, file));
  console.log(`${summary}: ${changed.length} files written, ${stale.length} removed`);
}
