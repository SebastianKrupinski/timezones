<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * One change of a zone's offset or abbreviation, or a yearly rule of such
 * changes: one STANDARD or DAYLIGHT block of the zone's iCalendar VTIMEZONE.
 *
 * With a rule and an end it repeated from start to end; with a rule and no
 * end it is in force today; without a rule it is a single change.
 *
 * @phpstan-import-type ObservanceData from TimeZones
 */
final readonly class Observance
{
    /**
     * @param 'standard'|'daylight' $type
     * @param string      $name  TZNAME, e.g. "CEST", "+0530"
     * @param string      $from  TZOFFSETFROM: offset before the change, e.g. "+01:00", "-04:56:02"
     * @param string      $to    TZOFFSETTO: offset after the change
     * @param string      $start DTSTART: first change, in local time before it (offset $from), e.g. "1996-03-31T02:00:00"
     * @param string|null $end   last change of the rule, in local time like $start; null while the rule is in force and for single changes
     * @param Rule|null   $rule  yearly repetition; null for a single change
     */
    public function __construct(
        public string $type,
        public string $name,
        public string $from,
        public string $to,
        public string $start,
        public ?string $end = null,
        public ?Rule $rule = null,
    ) {}

    /** @param ObservanceData $data */
    public static function fromArray(array $data): self
    {
        return new self(
            $data['type'],
            $data['name'],
            $data['from'],
            $data['to'],
            $data['start'],
            $data['end'] ?? null,
            isset($data['rule']) ? Rule::fromArray($data['rule']) : null,
        );
    }
}
