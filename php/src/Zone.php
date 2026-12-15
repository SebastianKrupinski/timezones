<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * A canonical time zone: its metadata (from IANA zone.tab / zone1970.tab)
 * and its full history as iCalendar VTIMEZONE observances.
 *
 * @phpstan-import-type ZoneData from TimeZones
 */
final readonly class Zone
{
    /**
     * @param string                         $id          canonical id, e.g. "Europe/Warsaw"
     * @param list<string>                   $countries   ISO 3166 codes; empty for zones like Etc/UTC
     * @param array{0: float, 1: float}|null $coordinates [latitude, longitude] of the principal location
     * @param string                         $comment     e.g. "most of Spain"; often empty
     * @param bool                           $selectable  whether pickers offer it: false for Etc/GMT±N, EST5EDT and the like
     * @param string|null                    $proleptic   abbreviation before the first observance (X-PROLEPTIC-TZNAME), usually "LMT"
     * @param list<Observance>               $observances in order of their start
     */
    public function __construct(
        public string $id,
        public array $countries,
        public ?array $coordinates,
        public string $comment,
        public bool $selectable,
        public ?string $proleptic,
        public array $observances,
    ) {}

    /** @param ZoneData $data */
    public static function fromArray(string $id, array $data): self
    {
        return new self(
            $id,
            $data['countries'],
            $data['coordinates'] === null ? null : [(float) $data['coordinates'][0], (float) $data['coordinates'][1]],
            $data['comment'],
            $data['selectable'],
            $data['proleptic'],
            array_map(Observance::fromArray(...), $data['observances']),
        );
    }
}
