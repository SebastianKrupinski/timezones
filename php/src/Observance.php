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
    /** offset before the change, in seconds east of UTC */
    private int $fromSeconds;
    /** first change, UTC epoch seconds */
    private int $startTime;
    /** last change of the rule, UTC epoch seconds; null while in force and for single changes */
    private ?int $endTime;
    /** seconds after local midnight the rule's changes happen */
    private int $timeOfDay;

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
    ) {
        $this->fromSeconds = ZoneOffset::parse($from);
        $local = $this->parseLocal($start);
        $this->startTime = $local - $this->fromSeconds;
        $this->endTime = $end === null ? null : $this->parseLocal($end) - $this->fromSeconds;
        $this->timeOfDay = (($local % 86400) + 86400) % 86400;
    }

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

    /** The offset in force after the change */
    public function offset(): ZoneOffset
    {
        return ZoneOffset::of($this->to, $this->name, $this->type);
    }

    /**
     * The observance's last change at or before an instant
     *
     * @param int $instant UTC epoch seconds
     *
     * @return int|null UTC epoch seconds of the change; null when the observance starts later
     */
    public function lastChange(int $instant): ?int
    {
        if ($instant < $this->startTime) {
            return null;
        }
        if ($this->rule === null) {
            return $this->startTime;
        }
        if ($this->endTime !== null && $instant >= $this->endTime) {
            return $this->endTime;
        }
        $year = (int) gmdate('Y', $instant + $this->fromSeconds);
        for ($y = $year + 1; $y >= $year - 1; $y--) {
            $day = $this->rule->dayIn($y);
            if ($day === null) {
                continue;
            }
            $change = $day + $this->timeOfDay - $this->fromSeconds;
            if ($change <= $instant && $change >= $this->startTime) {
                return $change;
            }
        }
        return $this->startTime;
    }

    /**
     * The observance's last change
     *
     * @return int|null UTC epoch seconds; null while its rule is in force
     */
    public function finalChange(): ?int
    {
        return $this->rule === null ? $this->startTime : $this->endTime;
    }

    /** UTC epoch seconds of a local date-time "1996-10-27T03:00:00", as if it were UTC */
    private function parseLocal(string $value): int
    {
        if (preg_match('/^(-?\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/', $value, $match) !== 1) {
            throw new \UnexpectedValueException("Bad date-time: {$value}");
        }
        return gmmktime((int) $match[4], (int) $match[5], (int) $match[6], (int) $match[2], (int) $match[3], (int) $match[1]);
    }
}
