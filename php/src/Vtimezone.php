<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * A zone as an iCalendar (RFC 5545) VTIMEZONE component: every observance is
 * one STANDARD or DAYLIGHT block. The only place the format is written;
 * mirrors ts/src/vtimezone.ts.
 */
final readonly class Vtimezone
{
    /**
     * @param Zone                         $zone  the zone
     * @param \DateTimeInterface|int|null  $from  keep only what is needed from this instant on (Zone::observancesFrom()); everything when null
     * @param string|null                  $tzurl TZURL is this followed by "<zone id>.ics"; no TZURL when null
     */
    public function __construct(
        public Zone $zone,
        public \DateTimeInterface|int|null $from = null,
        public ?string $tzurl = null,
    ) {}

    /** The component, CRLF line endings, folded */
    public function render(): string
    {
        $zone = $this->zone;
        $observances = $this->from === null ? $zone->observances : $zone->observancesFrom($this->from);
        $lines = ['BEGIN:VTIMEZONE', "TZID:{$zone->id}"];
        if ($this->tzurl !== null && $this->tzurl !== '') {
            $lines[] = "TZURL:{$this->tzurl}{$zone->id}.ics";
        }
        $lines[] = "X-LIC-LOCATION:{$zone->id}";
        if ($zone->proleptic !== null && ($observances[0] ?? null) === $zone->observances[0]) {
            $lines[] = "X-PROLEPTIC-TZNAME:{$zone->proleptic}";
        }
        foreach ($observances as $observance) {
            array_push($lines, ...$this->block($observance));
        }
        $lines[] = 'END:VTIMEZONE';
        return implode('', array_map(fn (string $line): string => $this->fold($line) . "\r\n", $lines));
    }

    /**
     * An observance's STANDARD or DAYLIGHT block, unfolded
     *
     * @param Observance $observance the observance
     *
     * @return list<string> content lines
     */
    private function block(Observance $observance): array
    {
        $kind = $observance->type === 'daylight' ? 'DAYLIGHT' : 'STANDARD';
        $lines = [
            "BEGIN:{$kind}",
            "TZNAME:{$observance->name}",
            'TZOFFSETFROM:' . str_replace(':', '', $observance->from),
            'TZOFFSETTO:' . str_replace(':', '', $observance->to),
            'DTSTART:' . str_replace(['-', ':'], '', $observance->start),
        ];
        if ($observance->rule !== null) {
            $lines[] = 'RRULE:' . $this->rrule($observance->rule, $observance->finalChange());
        }
        $lines[] = "END:{$kind}";
        return $lines;
    }

    /**
     * A rule's RRULE value
     *
     * @param Rule     $rule  the rule
     * @param int|null $until UTC epoch seconds of its last change; no UNTIL while it is in force
     *
     * @return string e.g. "FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU"
     */
    private function rrule(Rule $rule, ?int $until): string
    {
        $text = "FREQ=YEARLY;BYMONTH={$rule->month}";
        if ($rule->day !== null) {
            $text .= ";BYMONTHDAY={$rule->day}";
        }
        if ($rule->days !== null) {
            $text .= ';BYMONTHDAY=' . implode(',', range($rule->days[0], $rule->days[1]));
        }
        if ($rule->weekday !== null) {
            $text .= ';BYDAY=' . ($rule->week ?? '') . $rule->weekday;
        }
        if ($until !== null) {
            $text .= ';UNTIL=' . gmdate('Ymd\THis\Z', $until);
        }
        return $text;
    }

    /** RFC 5545 line folding: lines over 75 octets continue on lines starting with a space */
    private function fold(string $line): string
    {
        if (strlen($line) <= 75) {
            return $line;
        }
        return implode("\r\n ", [substr($line, 0, 75), ...str_split(substr($line, 75), 74)]);
    }
}
