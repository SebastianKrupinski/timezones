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

    /**
     * The day the rule falls on in a year
     *
     * @param int $year the year
     *
     * @return int|null UTC epoch seconds of that day's midnight; null when the rule does not fall in that year
     */
    public function dayIn(int $year): ?int
    {
        $first = gmmktime(0, 0, 0, $this->month, 1, $year);
        $length = (int) gmdate('t', $first);
        if ($this->day !== null) {
            return $this->day <= $length ? $first + ($this->day - 1) * 86400 : null;
        }
        $weekday = array_search($this->weekday, ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], true);
        if ($weekday === false) {
            throw new \UnexpectedValueException("Bad rule weekday: {$this->weekday}");
        }
        if ($this->days !== null) {
            [$from, $to] = $this->days;
            $day = $from + ($weekday - (int) gmdate('w', $first + ($from - 1) * 86400) + 7) % 7;
            return $day <= min($to, $length) ? $first + ($day - 1) * 86400 : null;
        }
        $week = $this->week ?? 1;
        if ($week > 0) {
            return $first + ((($weekday - (int) gmdate('w', $first) + 7) % 7) + ($week - 1) * 7) * 86400;
        }
        $last = $first + ($length - 1) * 86400;
        return $last - ((((int) gmdate('w', $last)) - $weekday + 7) % 7) * 86400;
    }
}
