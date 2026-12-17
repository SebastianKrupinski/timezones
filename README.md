# timezones

IANA time zone data in forms people and calendars can read:

- **`data/timezones.json`**: every zone's full history as iCalendar observances, plus legacy aliases, Windows names and per-zone metadata
- **`data/timezones.php`**: the same data as a PHP array, which OPcache keeps in memory
- **`data/zones/<Zone>.ics`**: one iCalendar `VTIMEZONE` file per zone, like [tzurl.org](https://www.tzurl.org/)
- small **TypeScript** and **PHP** wrappers to look zones up in code

All of it is generated from one pinned **IANA tz database** release (currently 2026f) and **CLDR** release (49).

## Installing

```sh
npm install @sebastiankrupinski/timezones
composer require sebastiankrupinski/timezones
```

Versions follow [semantic versioning](https://semver.org/). A new IANA or CLDR release is a patch release, so `^1.0` picks up new time zone data by itself.

## TypeScript / JavaScript

```js
import { canonical, zone, offset, vtimezone, zonesOfCountry, selectableZoneIds } from '@sebastiankrupinski/timezones';

canonical('Asia/Calcutta');          // 'Asia/Kolkata'
canonical('India Standard Time');    // 'Asia/Kolkata'
canonical('europe/warsaw');          // 'Europe/Warsaw'
canonical('Mars/Olympus');           // null

zone('US/Eastern');                  // { id: 'America/New_York', countries: ['US'], …, observances: [...] }
zonesOfCountry('PL');                // ['Europe/Warsaw']
selectableZoneIds();                 // picker list: no Etc/GMT±N, EST5EDT, …

offset('America/Vancouver', new Date('2026-01-15T20:00:00Z'));
// { offset: '-08:00', seconds: -28800, name: 'PST', type: 'standard' }

vtimezone('Europe/Warsaw', { from: new Date('2020-01-01T00:00:00Z') });
// BEGIN:VTIMEZONE
// TZID:Europe/Warsaw
// …
// END:VTIMEZONE
```

- `offset(zone, instant)` takes a `Date` or epoch milliseconds and returns the offset in force at that instant.
- `vtimezone(zone, options)` returns the zone's `VTIMEZONE` component. With `from`, it leaves out the history that does not matter from that instant on; with `tzurl`, it adds a `TZURL`.
- Both return `null` for an unknown zone.

Also exported: `allZoneIds()`, `isZone()`, `aliases()`, `windowsZones()`, `countries()`, `tzdb`, `cldr`, the raw `data`, and the types `ZoneEntry`, `ZoneOffset`, `VtimezoneOptions`, `Observance` and `Rule`.
The raw file is available as `@sebastiankrupinski/timezones/timezones.json`.

ES modules with type declarations. Requires Node 22+ or a bundler that supports JSON imports.

## PHP

```php
use SebastianKrupinski\TimeZones\TimeZones;

TimeZones::canonical('Asia/Calcutta');           // 'Asia/Kolkata'
TimeZones::canonical('Pacific Standard Time');   // 'America/Los_Angeles'
TimeZones::zone('Europe/Warsaw')?->countries;    // ['PL']
TimeZones::zonesOfCountry('PL');                 // ['Europe/Warsaw']

TimeZones::offset('Europe/Warsaw', time())?->name;   // 'CET' or 'CEST'

TimeZones::vtimezone('Europe/Warsaw', new DateTimeImmutable('2020-01-01T00:00:00Z'));
TimeZones::vtimezone('Europe/Warsaw', from: null, tzurl: 'https://example.com/zones/');
```

The methods work like their TypeScript counterparts; instants are a `DateTimeInterface` or UTC epoch seconds.
`zone()` returns a readonly `Zone` object with the same fields as the JSON, its observances as `Observance` objects and their rules as `Rule` objects.

Also available: `allZoneIds()`, `selectableZoneIds()`, `isZone()`, `aliases()`, `windowsZones()`, `countries()`, `tzdb()`, `cldr()`, and `data()` for the raw array.

Requires PHP 8.2+, no extensions.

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
| `start` | `DTSTART` | first change, in local time before it |
| `end` | `RRULE` `UNTIL` | last change of the `rule`, if it has ended |
| `rule` | `RRULE` | yearly repetition, if any |

A `rule` repeats the change every year:

| `rule` | `RRULE` |
| --- | --- |
| `{"month": 3, "week": 2, "weekday": "SU"}` | `FREQ=YEARLY;BYMONTH=3;BYDAY=2SU` (`week: -1`: the last) |
| `{"month": 4, "day": 1}` | `FREQ=YEARLY;BYMONTH=4;BYMONTHDAY=1` |
| `{"month": 10, "weekday": "FR", "days": [26, 31]}` | `FREQ=YEARLY;BYMONTH=10;BYMONTHDAY=26,…,31;BYDAY=FR` |

Other fields:

- `countries`, `coordinates`, `comment`: from IANA's `zone.tab`/`zone1970.tab`
- `selectable`: whether a time zone picker should offer the zone (false for `Etc/GMT±N`, `EST5EDT` and the like, which stay valid zones)
- `proleptic`: the abbreviation before the first change, usually `LMT`
- `aliases`: legacy names to canonical ids
- `windows`: Windows time zone names to canonical ids, from CLDR

The data is compiled with **backzone** (zones that differ only before 1970 keep their own history) and **rearguard** (daylight saving time is always the higher offset, as calendar software expects).

The `.ics` files in `data/zones/` hold each canonical zone's full history, with CRLF line endings and RFC 5545 folding. They are not in the Composer package; `vtimezone()` gives the same output without them.

## Generating the data

Everything in `data/` is generated, never edited by hand.

```sh
npm run data          # rebuild from generator/sources.json
npm run data:check    # verify the committed files match a fresh build
npm run data:latest   # move to the latest upstream releases, then rebuild
```

The generator builds IANA's `zic` (needs `make`, a C compiler and `tar`) and checks its output against zic's transitions. A daily workflow opens a pull request when IANA or CLDR publish a new release.

## Tests

```sh
npm install && npm run typecheck && npm test   # TypeScript
composer install && vendor/bin/phpunit         # PHP
```

## License

Code: [AGPL-3.0-or-later](LICENSE).
Data: see [NOTICE](NOTICE) (IANA tz database: public domain; CLDR: Unicode License v3).
