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

    /**
     * The offset in force at an instant: that of the last change at or before it,
     * local mean time before the first
     *
     * @param \DateTimeInterface|int $instant a date-time or UTC epoch seconds
     *
     * @return ZoneOffset
     */
    public function offset(\DateTimeInterface|int $instant): ZoneOffset
    {
        $latest = $this->observanceAt($instant);
        if ($latest !== null) {
            return $latest->offset();
        }
        $first = $this->observances[0];
        return ZoneOffset::of($first->from, $this->proleptic ?? $first->name, 'standard');
    }

    /**
     * The observance in force at an instant: the one with the last change at or before it
     *
     * @param \DateTimeInterface|int $instant a date-time or UTC epoch seconds
     *
     * @return Observance|null null before the zone's first change
     */
    public function observanceAt(\DateTimeInterface|int $instant): ?Observance
    {
        $time = $instant instanceof \DateTimeInterface ? $instant->getTimestamp() : $instant;
        $latest = null;
        $latestChange = null;
        foreach ($this->observances as $observance) {
            $change = $observance->lastChange($time);
            if ($change !== null && ($latestChange === null || $change > $latestChange)) {
                $latest = $observance;
                $latestChange = $change;
            }
        }
        return $latest;
    }

    /**
     * The observances needed from an instant on: the one in force then and every one with a change after it
     *
     * @param \DateTimeInterface|int $instant a date-time or UTC epoch seconds
     *
     * @return list<Observance>
     */
    public function observancesFrom(\DateTimeInterface|int $instant): array
    {
        $time = $instant instanceof \DateTimeInterface ? $instant->getTimestamp() : $instant;
        $current = $this->observanceAt($time);
        return array_values(array_filter(
            $this->observances,
            static fn (Observance $o): bool => $o === $current || $o->finalChange() === null || $o->finalChange() > $time,
        ));
    }
}
