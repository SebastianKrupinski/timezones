<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * Time zones from the IANA tz database (with CLDR Windows names), from
 * data/timezones.php: look a zone up by any of its names and get its
 * metadata and its history as iCalendar VTIMEZONE observances.
 *
 * The data is a plain PHP array file, so OPcache keeps it in shared memory.
 *
 * @phpstan-type RuleData array{month: int, week?: int, weekday?: string, day?: int, days?: array{0: int, 1: int}}
 * @phpstan-type ObservanceData array{type: 'standard'|'daylight', name: string, from: string, to: string, start: string, end?: string, rule?: RuleData}
 * @phpstan-type ZoneData array{countries: list<string>, coordinates: array{0: float|int, 1: float|int}|null, comment: string, selectable: bool, proleptic: string|null, observances: list<ObservanceData>}
 * @phpstan-type Data array{tzdb: string, cldr: string, zones: array<string, ZoneData>, aliases: array<string, string>, windows: array<string, string>, countries: array<string, string>}
 */
final class TimeZones
{
    /** @var Data|null */
    private static ?array $data = null;
    /** @var array<string, string>|null lowercased name => canonical id */
    private static ?array $lowercased = null;
    /** @var array<string, Zone> canonical id => zone, built on first use */
    private static array $zones = [];

    /** @return Data the raw data, as in data/timezones.json */
    public static function data(): array
    {
        /** @var Data */
        return self::$data ??= require dirname(__DIR__, 2) . '/data/timezones.php';
    }

    /** IANA tz database release the data was built from, e.g. "2026f" */
    public static function tzdb(): string
    {
        return self::data()['tzdb'];
    }

    /** CLDR release the Windows names come from */
    public static function cldr(): string
    {
        return self::data()['cldr'];
    }

    /** @return list<string> every canonical zone id, selectable or not, sorted */
    public static function allZoneIds(): array
    {
        return array_keys(self::data()['zones']);
    }

    /** @return list<string> canonical zone ids pickers offer (see Zone::$selectable), sorted */
    public static function selectableZoneIds(): array
    {
        $ids = [];
        foreach (self::data()['zones'] as $id => $entry) {
            if ($entry['selectable']) {
                $ids[] = (string) $id;
            }
        }
        return $ids;
    }

    /** Whether the id is a canonical zone id (not an alias or Windows name) */
    public static function isZone(string $id): bool
    {
        return isset(self::data()['zones'][$id]);
    }

    /**
     * The canonical zone id for a zone id, legacy alias (Asia/Calcutta) or
     * Windows name (India Standard Time); case-insensitive. Null when unknown.
     */
    public static function canonical(string $name): ?string
    {
        if ($name === '') {
            return null;
        }
        $data = self::data();
        if (isset($data['zones'][$name])) {
            return $name;
        }
        if (isset($data['aliases'][$name])) {
            return $data['aliases'][$name];
        }
        if (isset($data['windows'][$name])) {
            return $data['windows'][$name];
        }
        if (self::$lowercased === null) {
            self::$lowercased = [];
            foreach ([...$data['windows'], ...$data['aliases']] as $key => $id) {
                self::$lowercased[strtolower((string) $key)] = $id;
            }
            foreach (array_keys($data['zones']) as $id) {
                self::$lowercased[strtolower($id)] = $id;
            }
        }
        return self::$lowercased[strtolower($name)] ?? null;
    }

    /** A zone by any name canonical() accepts (under its canonical id); null when unknown */
    public static function zone(string $name): ?Zone
    {
        $id = self::canonical($name);
        if ($id === null) {
            return null;
        }
        return self::$zones[$id] ??= Zone::fromArray($id, self::data()['zones'][$id]);
    }

    /**
     * The offset in force in a zone (any name canonical() accepts) at an instant:
     * a date-time or UTC epoch seconds. Null when the zone is unknown.
     */
    public static function offset(string $name, \DateTimeInterface|int $instant): ?ZoneOffset
    {
        return self::zone($name)?->offset($instant);
    }

    /**
     * The zone's iCalendar VTIMEZONE component (CRLF line endings, folded), under
     * its canonical id as TZID. With $from, only what is needed from that instant
     * on: the observance in force then and every later one. Null when the zone is unknown.
     *
     * @param string                      $name  any name canonical() accepts
     * @param \DateTimeInterface|int|null $from  a date-time or UTC epoch seconds; everything when null
     * @param string|null                 $tzurl TZURL is this followed by "<zone id>.ics"; no TZURL when null
     */
    public static function vtimezone(string $name, \DateTimeInterface|int|null $from = null, ?string $tzurl = null): ?string
    {
        $zone = self::zone($name);
        return $zone === null ? null : (new Vtimezone($zone, $from, $tzurl))->render();
    }

    /** @return array<string, string> legacy name => canonical zone id */
    public static function aliases(): array
    {
        return self::data()['aliases'];
    }

    /** @return array<string, string> Windows time zone name => canonical zone id (CLDR default territory) */
    public static function windowsZones(): array
    {
        return self::data()['windows'];
    }

    /** @return array<string, string> ISO 3166 country code => English name */
    public static function countries(): array
    {
        return self::data()['countries'];
    }

    /** @return list<string> canonical zone ids of a country (ISO 3166 code, case-insensitive) */
    public static function zonesOfCountry(string $code): array
    {
        $upper = strtoupper($code);
        $ids = [];
        foreach (self::data()['zones'] as $id => $entry) {
            if (in_array($upper, $entry['countries'], true)) {
                $ids[] = (string) $id;
            }
        }
        return $ids;
    }
}
