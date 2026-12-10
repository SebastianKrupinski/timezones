<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * A yearly repetition (iCalendar RRULE FREQ=YEARLY) of an observance's change,
 * always in one month, at the time of day of the observance's start. The day
 * is given one of three ways:
 *
 *   month 3, week 2, weekday "SU"        second Sunday (week -1: the last one)
 *   month 4, day 1                       1 April
 *   month 3, weekday "SU", days [8, 14]  the Sunday falling on the 8th to 14th
 *
 * @phpstan-import-type RuleData from TimeZones
 */
final readonly class Rule
{
    /**
     * @param int                       $month   1-12 (BYMONTH)
     * @param int|null                  $week    1-4, or -1 for the last (BYDAY ordinal); with $weekday
     * @param string|null               $weekday "SU", "MO", "TU", "WE", "TH", "FR" or "SA" (BYDAY)
     * @param int|null                  $day     day of the month (BYMONTHDAY)
     * @param array{0: int, 1: int}|null $days   first and last day of the month the weekday falls on; with $weekday
     */
    public function __construct(
        public int $month,
        public ?int $week = null,
        public ?string $weekday = null,
        public ?int $day = null,
        public ?array $days = null,
    ) {}

    /** @param RuleData $data */
    public static function fromArray(array $data): self
    {
        return new self($data['month'], $data['week'] ?? null, $data['weekday'] ?? null, $data['day'] ?? null, $data['days'] ?? null);
    }
}
