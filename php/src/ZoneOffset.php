<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones;

/**
 * The offset from UTC in force in a zone at an instant.
 */
final readonly class ZoneOffset
{
    /**
     * @param string                $offset  e.g. "+02:00", "-04:56:02"
     * @param int                   $seconds the same in seconds east of UTC
     * @param string                $name    abbreviation, e.g. "CEST", "+0530"
     * @param 'standard'|'daylight' $type
     */
    public function __construct(
        public string $offset,
        public int $seconds,
        public string $name,
        public string $type,
    ) {}

    /**
     * An offset from its text
     *
     * @param string                $offset e.g. "+02:00"
     * @param string                $name   abbreviation
     * @param 'standard'|'daylight' $type
     *
     * @return self
     */
    public static function of(string $offset, string $name, string $type): self
    {
        return new self($offset, self::parse($offset), $name, $type);
    }

    /**
     * Seconds east of UTC of an offset
     *
     * @param string $offset e.g. "+01:00", "-04:56:02"
     *
     * @return int
     */
    public static function parse(string $offset): int
    {
        if (preg_match('/^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/', $offset, $match) !== 1) {
            throw new \UnexpectedValueException("Bad offset: {$offset}");
        }
        $seconds = (int) $match[2] * 3600 + (int) $match[3] * 60 + (int) ($match[4] ?? 0);
        return $match[1] === '-' ? -$seconds : $seconds;
    }
}
