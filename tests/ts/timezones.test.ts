import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  aliases, allZoneIds, canonical, countries, isZone, offset, selectableZoneIds, tzdb, windowsZones, zone, zonesOfCountry,
} from '../../ts/dist/index.js';
import { expandObservances } from '../../generator/expand.ts';

interface Fixtures {
  canonical: Record<string, string | null>;
  countries: Record<string, string[]>;
  selectable: string[];
  notSelectable: string[];
  offsets: { zone: string; at: string; offset: string | null; name: string | null; type: string | null }[];
}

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

test('every zone has its data/zones/*.ics file', () => {
  for (const id of allZoneIds()) {
    const text = ics(id);
    assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'), id);
    assert.ok(text.includes(`\r\nTZID:${id}\r\n`), id);
  }
});
