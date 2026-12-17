import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  aliases, allZoneIds, canonical, countries, isZone, offset, selectableZoneIds, tzdb, vtimezone, windowsZones, zone, zonesOfCountry,
} from '../../ts/dist/index.js';
import { zoneOffset } from '../../ts/dist/offsets.js';
import { observancesFrom } from '../../ts/dist/vtimezone.js';
import { expandObservances } from '../../generator/expand.ts';

interface Fixtures {
  canonical: Record<string, string | null>;
  countries: Record<string, string[]>;
  selectable: string[];
  notSelectable: string[];
  offsets: { zone: string; at: string; offset: string | null; name: string | null; type: string | null }[];
  vtimezone: { zone: string; from: string; proleptic: boolean; blocks: string[] }[];
}

const TZURL = 'https://raw.githubusercontent.com/SebastianKrupinski/timezones/main/data/zones/';

/** "DAYLIGHT CEST 19960331T020000" for each STANDARD or DAYLIGHT block */
const blocks = (text: string): string[] =>
  [...text.matchAll(/BEGIN:(STANDARD|DAYLIGHT)\r\nTZNAME:([^\r]*)\r\n(?:[^\r]*\r\n){2}DTSTART:([^\r]*)/g)].map(m => `${m[1]} ${m[2]} ${m[3]}`);

const fixtures = JSON.parse(readFileSync(new URL('../fixtures/cases.json', import.meta.url), 'utf8')) as Fixtures;
const ics = (id: string): string => readFileSync(new URL(`../../data/zones/${id}.ics`, import.meta.url), 'utf8');

test('canonical names', () => {
  for (const [name, expected] of Object.entries(fixtures.canonical)) {
    assert.equal(canonical(name), expected, name);
  }
});

test('zones of a country', () => {
  for (const [code, expected] of Object.entries(fixtures.countries)) {
    assert.deepEqual(zonesOfCountry(code), expected, code);
  }
});

test('selectable zones', () => {
  const selectable = selectableZoneIds();
  for (const id of fixtures.selectable) {
    assert.equal(zone(id)?.selectable, true, id);
    assert.ok(selectable.includes(id), id);
  }
  for (const id of fixtures.notSelectable) {
    assert.ok(isZone(id), id);
    assert.equal(zone(id)?.selectable, false, id);
    assert.ok(!selectable.includes(id), id);
  }
  for (const id of allZoneIds()) {
    const entry = zone(id);
    assert.equal(entry?.selectable, (entry?.countries.length ?? 0) > 0 || id === 'Etc/UTC', id);
  }
  assert.deepEqual(selectable, [...selectable].sort());
});

test('offset at an instant', () => {
  for (const c of fixtures.offsets) {
    const result = offset(c.zone, new Date(c.at));
    if (c.offset === null) {
      assert.equal(result, null, c.zone);
      continue;
    }
    assert.deepEqual(
      result && { offset: result.offset, name: result.name, type: result.type },
      { offset: c.offset, name: c.name, type: c.type },
      `${c.zone} ${c.at}`,
    );
  }
  assert.equal(offset('Europe/Warsaw', Date.UTC(2026, 6, 1))?.seconds, 7200);
});

test('offset at and just before every transition through 2100', () => {
  for (const id of allZoneIds()) {
    for (const t of expandObservances(zone(id)?.observances ?? [], 2100)) {
      const at = offset(id, t.time * 1000);
      assert.deepEqual(
        at && { seconds: at.seconds, name: at.name, daylight: at.type === 'daylight' },
        { seconds: t.offset, name: t.name, daylight: t.dst },
        `${id} at ${t.time}`,
      );
      assert.equal(offset(id, t.time * 1000 - 1)?.seconds, t.fromOffset, `${id} before ${t.time}`);
    }
  }
});

test('catalog is consistent', () => {
  assert.match(tzdb, /^\d{4}[a-z]$/);
  const ids = allZoneIds();
  assert.ok(ids.length > 400);
  assert.ok(isZone('Europe/Amsterdam'), 'backzone keeps Amsterdam as a zone');
  assert.ok(!isZone('Asia/Calcutta'));
  for (const target of [...Object.values(aliases()), ...Object.values(windowsZones())]) {
    assert.ok(isZone(target), target);
  }
  const known = countries();
  for (const id of ids) {
    const entry = zone(id);
    assert.equal(entry?.id, id);
    assert.ok(entry.observances.length > 0, id);
    for (const code of entry.countries) assert.ok(known[code], `${id}: ${code}`);
  }
});

test('zone lookup by alias and Windows name', () => {
  assert.equal(zone('Asia/Calcutta')?.id, 'Asia/Kolkata');
  assert.equal(zone('Pacific Standard Time')?.id, 'America/Los_Angeles');
  assert.equal(zone('Mars/Olympus'), null);
  const warsaw = zone('europe/warsaw');
  assert.deepEqual(warsaw?.countries, ['PL']);
  assert.deepEqual(warsaw?.observances.at(-1), {
    type: 'standard', name: 'CET', from: '+02:00', to: '+01:00', start: '1996-10-27T03:00:00', rule: { month: 10, week: -1, weekday: 'SU' },
  });
});

test('vtimezone() trimmed from an instant', () => {
  for (const c of fixtures.vtimezone) {
    const text = vtimezone(c.zone, { from: new Date(c.from) }) ?? '';
    assert.ok(text.startsWith(`BEGIN:VTIMEZONE\r\nTZID:${canonical(c.zone)}\r\n`), c.zone);
    assert.equal(text.includes('X-PROLEPTIC-TZNAME:'), c.proleptic, `${c.zone} ${c.from}`);
    assert.deepEqual(blocks(text), c.blocks, `${c.zone} ${c.from}`);
  }
  assert.equal(vtimezone('Mars/Olympus'), null);
  assert.ok(!vtimezone('Europe/Warsaw')?.includes('TZURL:'));
});

test('vtimezone() without from is the VTIMEZONE of the .ics file', () => {
  for (const id of allZoneIds()) {
    const text = ics(id);
    assert.equal(vtimezone(id, { tzurl: TZURL }), text.slice(text.indexOf('BEGIN:VTIMEZONE'), text.indexOf('END:VTIMEZONE\r\n') + 15), id);
  }
});

test('trimmed observances give the same offsets from their instant on', () => {
  const froms = [Date.UTC(1970, 0, 1), Date.UTC(2000, 0, 1), Date.UTC(2026, 5, 1), Date.UTC(2040, 0, 1)].map(ms => ms / 1000);
  for (const id of allZoneIds()) {
    const entry = zone(id)!;
    const transitions = expandObservances(entry.observances, 2100).map(t => t.time);
    for (const from of froms) {
      const trimmed = { ...entry, observances: observancesFrom(entry.observances, from) };
      for (const t of [from, ...transitions.filter(t => t > from).flatMap(t => [t - 1, t])]) {
        assert.deepEqual(zoneOffset(trimmed, t), zoneOffset(entry, t), `${id} from ${from} at ${t}`);
      }
    }
  }
});

test('every zone has its data/zones/*.ics file', () => {
  for (const id of allZoneIds()) {
    const text = ics(id);
    assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'), id);
    assert.ok(text.includes(`\r\nTZID:${id}\r\n`), id);
  }
});
