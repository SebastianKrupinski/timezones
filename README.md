# timezones

IANA time zone data in forms people and calendars can read:

- **`data/timezones.json`**: every zone's full history as iCalendar observances, plus legacy aliases, Windows names and per-zone metadata, laid out for reading and for readable diffs
- **`data/timezones.php`**: the same data as a PHP array, which OPcache keeps in memory
- **`data/zones/<Zone>.ics`**: one iCalendar `VTIMEZONE` file per zone, like [tzurl.org](https://www.tzurl.org/)
- small **TypeScript** and **PHP** wrappers to look zones up in code

All of it is generated from one pinned **IANA tz database** release (currently 2026f) and **CLDR** release (49).

## The data

```json
{
  "tzdb": "2026f",
  "cldr": "49",
  "zones": {
    "America/New_York": {
      "countries": ["US"],
      "coordinates": [40.7142, -74.0064],
      "comment": "Eastern (most areas)",
      "selectable": true,
      "proleptic": "LMT",
      "observances": [
        {"type": "standard", "name": "EST", "from": "-04:56:02", "to": "-05:00", "start": "1883-11-18T12:03:58"},
        {"type": "daylight", "name": "EDT", "from": "-05:00", "to": "-04:00", "start": "1918-03-31T02:00:00", "end": "1920-03-28T02:00:00", "rule": {"month": 3, "week": -1, "weekday": "SU"}},
        …
        {"type": "daylight", "name": "EDT", "from": "-05:00", "to": "-04:00", "start": "1974-01-06T02:00:00"},
        {"type": "daylight", "name": "EDT", "from": "-05:00", "to": "-04:00", "start": "1975-02-23T02:00:00"},
        …
        {"type": "daylight", "name": "EDT", "from": "-05:00", "to": "-04:00", "start": "2007-03-11T02:00:00", "rule": {"month": 3, "week": 2, "weekday": "SU"}},
        {"type": "standard", "name": "EST", "from": "-04:00", "to": "-05:00", "start": "2007-11-04T02:00:00", "rule": {"month": 11, "week": 1, "weekday": "SU"}}
      ]
    }
  },
  "aliases": {"US/Eastern": "America/New_York", …},
  "windows": {"Eastern Standard Time": "America/New_York", …},
  "countries": {"US": "United States", …}
}
```

Each **observance** is one `STANDARD` or `DAYLIGHT` block of the zone's `VTIMEZONE`:

| Field | iCalendar | |
| --- | --- | --- |
| `type` | `STANDARD` / `DAYLIGHT` | |
| `name` | `TZNAME` | abbreviation, e.g. `CEST`, `+0530` |
| `from`, `to` | `TZOFFSETFROM`, `TZOFFSETTO` | UTC offset before and after the change |
| `start` | `DTSTART` | first change, in local time before it (offset `from`) |
| `end` | `RRULE` `UNTIL` | last change of the `rule`, in local time like `start` (UTC in the `.ics` files) |
| `rule` | `RRULE` | yearly repetition, if any (below) |

A `rule` repeats the change every year, in one month, at the time of day of `start`:

| `rule` | `RRULE` | |
| --- | --- | --- |
| `{"month": 3, "week": 2, "weekday": "SU"}` | `FREQ=YEARLY;BYMONTH=3;BYDAY=2SU` | second Sunday of March (`week: -1`: the last) |
| `{"month": 4, "day": 1}` | `FREQ=YEARLY;BYMONTH=4;BYMONTHDAY=1` | 1 April |
| `{"month": 10, "weekday": "FR", "days": [26, 31]}` | `FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=26,…,31;BYDAY=FR` | the Friday falling on the 26th–31st |

An observance with a `rule` and an `end` repeated from `start` to `end`.
One with a `rule` and no `end` is in force today, and one without a `rule` is a single change.

`proleptic` is the abbreviation before the first change (`X-PROLEPTIC-TZNAME`, usually `LMT`).

Other zone fields come from IANA's `zone.tab`/`zone1970.tab`: `countries` (ISO 3166 codes; empty for zones like `Etc/UTC`),
`coordinates` (`[latitude, longitude]` or `null`) and `comment`.
A country whose `zone.tab` zone is a link is listed under the zone it links to:
`Europe/Prague` has `["CZ", "SK"]`, as `Europe/Bratislava` links to it.
`coordinates` and `comment` stay those of the zone's own row.
`selectable` is whether a time zone picker should offer the zone: true for zones with a country and for `Etc/UTC`,
false for `Etc/GMT`, `Etc/GMT±N`, `EST5EDT`, `CST6CDT`, `MST7MDT` and `PST8PDT`.
Those stay valid zones: `canonical()`, `isZone()` and `zone()` accept them.
`aliases` maps legacy names to canonical ids (`Asia/Calcutta` → `Asia/Kolkata`).
`windows` maps Windows time zone names to canonical ids, from CLDR's default-territory mapping.

How the data is compiled:

- **backzone**: zones that differ from another only before 1970 (e.g. `Europe/Amsterdam`, `Atlantic/Reykjavik`) keep their real history instead of becoming links.
- **rearguard**: daylight saving time is always the higher offset. So `Europe/Dublin` has IST as `DAYLIGHT` in summer, which is what calendar software expects.

## iCalendar files

`data/zones/` holds one file per canonical zone, e.g. [`data/zones/Europe/Warsaw.ics`](data/zones/Europe/Warsaw.ics):

```
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//sebastiankrupinski/timezones//NONSGML tzdb 2026f//EN
BEGIN:VTIMEZONE
TZID:Europe/Warsaw
TZURL:https://raw.githubusercontent.com/SebastianKrupinski/timezones/main/d
 ata/zones/Europe/Warsaw.ics
X-LIC-LOCATION:Europe/Warsaw
X-PROLEPTIC-TZNAME:LMT
…
BEGIN:STANDARD
TZNAME:CET
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
DTSTART:19961027T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
END:VCALENDAR
```

The files have the zone's full history since local mean time.
Yearly runs are written as `RRULE`s with `UNTIL`; every other change is a block of its own.
They use CRLF line endings and RFC 5545 line folding.
`TZURL` points at the file itself on GitHub.
Only canonical zones have files: resolve an alias first (`canonical()` below), and use the canonical id as the `TZID`.

To put a zone in a calendar file, prefer `vtimezone()` (below): it gives the same component, can leave out the history before a date, and needs no `.ics` file (the Composer package does not ship them).

## TypeScript / JavaScript

```js
import { canonical, zone, selectableZoneIds, zonesOfCountry, tzdb } from '@sebastiankrupinski/timezones';

canonical('Asia/Calcutta');          // 'Asia/Kolkata'
canonical('India Standard Time');    // 'Asia/Kolkata'
canonical('europe/warsaw');          // 'Europe/Warsaw'
canonical('Mars/Olympus');           // null

zone('US/Eastern');                  // { id: 'America/New_York', countries: ['US'], …, observances: [...] }
zonesOfCountry('PL');                // ['Europe/Warsaw']
selectableZoneIds();                 // picker list: no Etc/GMT±N, EST5EDT, …

offset('America/Vancouver', new Date('2026-01-15T20:00:00Z'));
                                     // { offset: '-08:00', seconds: -28800, name: 'PST', type: 'standard' }
offset('America/Vancouver', new Date('2027-01-15T20:00:00Z'));
                                     // { offset: '-07:00', seconds: -25200, name: 'MST', type: 'standard' }
offset('Europe/Warsaw', Date.now());   // the offset in force now
```

`offset()` takes a `Date` or epoch milliseconds and returns the offset in force in the zone at that instant, from the zone's observances: the last change at or before the instant decides it.
Before a zone's first change it gives local mean time (`LMT`).
It returns `null` for an unknown zone.

```js
vtimezone('Europe/Warsaw', { from: new Date('2020-01-01T00:00:00Z') });
// BEGIN:VTIMEZONE
// TZID:Europe/Warsaw
// X-LIC-LOCATION:Europe/Warsaw
// BEGIN:DAYLIGHT … RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU … END:DAYLIGHT
// BEGIN:STANDARD … RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU … END:STANDARD
// END:VTIMEZONE
```

`vtimezone()` gives the zone's iCalendar `VTIMEZONE` component, CRLF line endings and folded, with its canonical id as `TZID`.
With `from` (a `Date` or epoch milliseconds), it keeps only what is needed from that instant on: the observance in force then and every observance with a change after it, so the offset of any instant from `from` on is the same as with the full history.
Without `from`, it is the component of the zone's `.ics` file. `tzurl` adds a `TZURL` (that base followed by `<zone id>.ics`); there is none by default.
It returns `null` for an unknown zone.

Also exported: `allZoneIds()`, `isZone()`, `aliases()`, `windowsZones()`, `countries()`, `cldr`, the raw `data`, and the types `ZoneEntry`, `ZoneOffset`, `VtimezoneOptions`, `Observance` and `Rule`.
The raw file is exported as `@sebastiankrupinski/timezones/timezones.json`.

ES modules with type declarations. Requires Node 22+ or a bundler that supports JSON imports.

## PHP

```php
use SebastianKrupinski\TimeZones\TimeZones;

TimeZones::canonical('Asia/Calcutta');           // 'Asia/Kolkata'
TimeZones::canonical('Pacific Standard Time');   // 'America/Los_Angeles'
TimeZones::zone('Europe/Warsaw')?->countries;    // ['PL']
TimeZones::zonesOfCountry('PL');                 // ['Europe/Warsaw']
TimeZones::zone('Etc/GMT+5')?->selectable;       // false

TimeZones::offset('America/Vancouver', new DateTimeImmutable('2027-01-15T20:00:00Z'));
                                                 // ZoneOffset { offset: '-07:00', seconds: -25200, name: 'MST', type: 'standard' }
TimeZones::offset('Europe/Warsaw', time())?->name;   // 'CET' or 'CEST'
```

`offset()` takes a `DateTimeInterface` or UTC epoch seconds and works like the TypeScript one.
It is a shortcut for `TimeZones::zone($name)?->offset($instant)`: `Zone::offset()` picks the latest change, which `Observance::lastChange()` finds with `Rule::dayIn()`.

```php
TimeZones::vtimezone('Europe/Warsaw', new DateTimeImmutable('2020-01-01T00:00:00Z'));   // as in TypeScript
TimeZones::vtimezone('Europe/Warsaw', from: null, tzurl: 'https://example.com/zones/');  // full history, with a TZURL
```

`vtimezone()` takes the start as a `DateTimeInterface` or UTC epoch seconds and works like the TypeScript one.
It is a shortcut for `(new Vtimezone($zone, $from, $tzurl))->render()`: `Vtimezone` writes the format, `Zone::observancesFrom()` decides which observances it needs.

`zone()` returns a `Zone` (or `null`): a readonly object with the same fields as the JSON, its `observances` as `Observance` objects and their `rule` as a `Rule`:

```php
$zone = TimeZones::zone('US/Eastern');                  // Zone { id: 'America/New_York', … }
$last = $zone->observances[array_key_last($zone->observances)];
$last->name;                                           // 'EST'
$last->end;                                            // null: still in force
$last->rule?->month;                                   // 11
```

Also available: `allZoneIds()`, `selectableZoneIds()`, `isZone()`, `aliases()`, `windowsZones()`, `countries()`, `tzdb()`, `cldr()`, and `data()` for the raw array.

Requires PHP 8.2+, no extensions.

## Repository layout

```
data/                 generated, never edited by hand
  timezones.json
  timezones.php
  zones/<Zone>.ics
generator/            builds data/ (TypeScript, run by Node)
ts/src/               TypeScript wrapper (built to ts/dist/)
php/src/              PHP wrapper
tests/                fixtures/ (shared cases), ts/, php/
```

## Installing

The repository is both an npm and a Composer package; the same tag serves both.

```sh
composer require sebastiankrupinski/timezones
npm install @sebastiankrupinski/timezones
```

Versions follow [semantic versioning](https://semver.org/) for the API:
a new IANA or CLDR release is a patch release (`1.0.0` → `1.0.1`), so `^1.0` picks up new time zone data by itself;
new features are minor releases and breaking changes major ones.
Which releases the data comes from is in `tzdb()` and `cldr()` and in the data's `tzdb` and `cldr` fields; the `.ics` files' `PRODID` names the tzdb release.

## Generating

Everything in `data/` is generated, never edited by hand.
It is committed because Composer installs tags as they are, and so that `TZURL`s resolve.

```sh
npm run data          # rebuild from generator/sources.json
npm run data:check    # verify the committed files match a fresh build
npm run data:latest   # move to the latest upstream releases, then rebuild
```

The generator does the following:

1. Downloads the pinned releases and verifies their SHA-512 checksums.
2. Builds IANA's `zic` from the release (needs `make`, a C compiler and `tar`) and compiles every zone.
3. Reads the compiled transitions and writes them as observances: yearly runs become `RRULE`s, every other change an observance of its own, and the zone's POSIX rule the open-ended `RRULE`s.
4. Expands every zone's observances again from their text and checks that they reproduce zic's transitions exactly through 2037, and its POSIX rule through 2200. The build fails on any difference.

It is TypeScript, run directly by Node (22.18+, type stripping).

The **Update time zone data** workflow runs daily (and on demand). When IANA or CLDR publish a release, it does the following:

1. Moves `generator/sources.json` to the new release and bumps the patch version.
2. Rebuilds the data and runs both test suites.
3. Opens a pull request with the diff.

Merge it, then tag the merge commit to release. On every push, CI checks that the committed files match a fresh build.

## Tests

```sh
npm install && npm run typecheck && npm test   # TypeScript (tests run against the built ts/dist/)
composer install && vendor/bin/phpunit         # PHP
```

Both suites check that `vtimezone()` without a start reproduces every `.ics` file, and that a trimmed one gives the same offsets from its start on. Both run the shared cases in `tests/fixtures/cases.json` (the `offsets` cases come from an independent tzdata of the same release),
the TypeScript suite checks `offset()` at and just before every transition of every zone through 2100, and the PHP suite checks it at and just before every observance's first and last change, and that `timezones.php` holds exactly the JSON's data. CI's `data:check` makes sure the committed data and `.ics` files match a fresh build.

## License

Code: [AGPL-3.0-or-later](LICENSE).
Data: see [NOTICE](NOTICE) (IANA tz database: public domain; CLDR: Unicode License v3).
