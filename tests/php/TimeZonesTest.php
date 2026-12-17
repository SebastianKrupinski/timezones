<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use SebastianKrupinski\TimeZones\Observance;
use SebastianKrupinski\TimeZones\Rule;
use SebastianKrupinski\TimeZones\TimeZones;
use SebastianKrupinski\TimeZones\Zone;

final class TimeZonesTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function fixtures(): array
    {
        return json_decode((string) file_get_contents(__DIR__ . '/../fixtures/cases.json'), true, 512, JSON_THROW_ON_ERROR);
    }

    /** UTC epoch seconds of a local date-time at an offset such as "-04:56:02" */
    private static function utc(string $local, string $offset): int
    {
        preg_match('/^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/', $offset, $match);
        $seconds = (int) $match[2] * 3600 + (int) $match[3] * 60 + (int) ($match[4] ?? 0);
        return (new \DateTimeImmutable($local . 'Z'))->getTimestamp() - ($match[1] === '-' ? -$seconds : $seconds);
    }

    private static function ics(string $id): string
    {
        return (string) file_get_contents(__DIR__ . "/../../data/zones/{$id}.ics");
    }

    /** @return iterable<string, array{string, ?string}> */
    public static function canonicalCases(): iterable
    {
        foreach (self::fixtures()['canonical'] as $name => $expected) {
            yield "'{$name}'" => [(string) $name, $expected];
        }
    }

    #[DataProvider('canonicalCases')]
    public function testCanonical(string $name, ?string $expected): void
    {
        self::assertSame($expected, TimeZones::canonical($name));
    }

    public function testZonesOfCountry(): void
    {
        foreach (self::fixtures()['countries'] as $code => $expected) {
            self::assertSame($expected, TimeZones::zonesOfCountry((string) $code), (string) $code);
        }
    }

    public function testSelectableZones(): void
    {
        $selectable = TimeZones::selectableZoneIds();
        foreach (self::fixtures()['selectable'] as $id) {
            self::assertTrue(TimeZones::zone($id)?->selectable, $id);
            self::assertContains($id, $selectable, $id);
        }
        foreach (self::fixtures()['notSelectable'] as $id) {
            self::assertTrue(TimeZones::isZone($id), $id);
            self::assertFalse(TimeZones::zone($id)?->selectable, $id);
            self::assertNotContains($id, $selectable, $id);
        }
        $sorted = $selectable;
        sort($sorted);
        self::assertSame($sorted, $selectable);
    }

    public function testOffset(): void
    {
        foreach (self::fixtures()['offsets'] as $case) {
            $result = TimeZones::offset($case['zone'], new \DateTimeImmutable($case['at']));
            $label = "{$case['zone']} {$case['at']}";
            if ($case['offset'] === null) {
                self::assertNull($result, $label);
                continue;
            }
            self::assertNotNull($result, $label);
            self::assertSame([$case['offset'], $case['name'], $case['type']], [$result->offset, $result->name, $result->type], $label);
        }
        self::assertSame(7200, TimeZones::offset('Europe/Warsaw', gmmktime(12, 0, 0, 7, 1, 2026))?->seconds);
    }

    public function testOffsetAtEveryObservanceBoundary(): void
    {
        foreach (TimeZones::allZoneIds() as $id) {
            $zone = TimeZones::zone($id);
            self::assertNotNull($zone);
            foreach ($zone->observances as $observance) {
                $changes = [self::utc($observance->start, $observance->from)];
                if ($observance->end !== null) {
                    $changes[] = self::utc($observance->end, $observance->from);
                }
                foreach ($changes as $change) {
                    $at = TimeZones::offset($id, $change);
                    self::assertSame([$observance->to, $observance->name, $observance->type], [$at?->offset, $at?->name, $at?->type], "{$id} at {$change}");
                    self::assertSame($observance->from, TimeZones::offset($id, $change - 1)?->offset, "{$id} before {$change}");
                }
            }
        }
    }

    public function testVtimezoneTrimmedFromAnInstant(): void
    {
        foreach (self::fixtures()['vtimezone'] as $case) {
            $text = (string) TimeZones::vtimezone($case['zone'], new \DateTimeImmutable($case['from']));
            $label = "{$case['zone']} {$case['from']}";
            self::assertStringStartsWith("BEGIN:VTIMEZONE\r\nTZID:" . TimeZones::canonical($case['zone']) . "\r\n", $text, $label);
            self::assertSame($case['proleptic'], str_contains($text, 'X-PROLEPTIC-TZNAME:'), $label);
            preg_match_all('/BEGIN:(STANDARD|DAYLIGHT)\r\nTZNAME:([^\r]*)\r\n(?:[^\r]*\r\n){2}DTSTART:([^\r]*)/', $text, $matches, PREG_SET_ORDER);
            self::assertSame($case['blocks'], array_map(static fn (array $m): string => "{$m[1]} {$m[2]} {$m[3]}", $matches), $label);
        }
        self::assertNull(TimeZones::vtimezone('Mars/Olympus'));
        self::assertStringNotContainsString('TZURL:', (string) TimeZones::vtimezone('Europe/Warsaw'));
    }

    public function testVtimezoneWithoutFromIsTheVtimezoneOfTheIcsFile(): void
    {
        $tzurl = 'https://raw.githubusercontent.com/SebastianKrupinski/timezones/main/data/zones/';
        foreach (TimeZones::allZoneIds() as $id) {
            $text = self::ics($id);
            $start = (int) strpos($text, 'BEGIN:VTIMEZONE');
            $end = (int) strpos($text, "END:VTIMEZONE\r\n") + 15;
            self::assertSame(substr($text, $start, $end - $start), TimeZones::vtimezone($id, null, $tzurl), $id);
        }
    }

    public function testTrimmedObservancesGiveTheSameOffsetsFromTheirInstantOn(): void
    {
        foreach (TimeZones::allZoneIds() as $id) {
            $zone = TimeZones::zone($id);
            self::assertNotNull($zone);
            foreach ([0, 946684800, 1780272000, 2208988800] as $from) {
                $trimmed = new Zone($id, $zone->countries, $zone->coordinates, $zone->comment, $zone->selectable, $zone->proleptic, $zone->observancesFrom($from));
                $instants = [$from];
                foreach ($zone->observances as $observance) {
                    $change = $observance->finalChange();
                    if ($change !== null && $change > $from) {
                        array_push($instants, $change - 1, $change);
                    }
                }
                foreach ($instants as $instant) {
                    self::assertEquals($zone->offset($instant), $trimmed->offset($instant), "{$id} from {$from} at {$instant}");
                }
            }
        }
    }

    public function testPhpDataMatchesJson(): void
    {
        $json = json_decode((string) file_get_contents(__DIR__ . '/../../data/timezones.json'), true, 512, JSON_THROW_ON_ERROR);
        self::assertSame($json, TimeZones::data());
    }

    public function testCatalogIsConsistent(): void
    {
        self::assertMatchesRegularExpression('/^\d{4}[a-z]$/', TimeZones::tzdb());
        self::assertGreaterThan(400, count(TimeZones::allZoneIds()));
        self::assertTrue(TimeZones::isZone('Europe/Amsterdam'), 'backzone keeps Amsterdam as a zone');
        self::assertFalse(TimeZones::isZone('Asia/Calcutta'));
        foreach ([...array_values(TimeZones::aliases()), ...array_values(TimeZones::windowsZones())] as $target) {
            self::assertTrue(TimeZones::isZone($target), $target);
        }
        $countries = TimeZones::countries();
        foreach (TimeZones::allZoneIds() as $id) {
            $zone = TimeZones::zone($id);
            self::assertNotNull($zone);
            self::assertSame($id, $zone->id);
            self::assertNotEmpty($zone->observances, $id);
            foreach ($zone->countries as $code) {
                self::assertArrayHasKey($code, $countries, "{$id}: {$code}");
            }
        }
    }

    public function testZoneLookupByAliasAndWindowsName(): void
    {
        self::assertSame('Asia/Kolkata', TimeZones::zone('Asia/Calcutta')?->id);
        self::assertSame('America/Los_Angeles', TimeZones::zone('Pacific Standard Time')?->id);
        self::assertNull(TimeZones::zone('Mars/Olympus'));
        self::assertSame(TimeZones::zone('Asia/Kolkata'), TimeZones::zone('Asia/Calcutta'), 'zones are built once');
        $warsaw = TimeZones::zone('europe/warsaw');
        self::assertNotNull($warsaw);
        self::assertSame(['PL'], $warsaw->countries);
        self::assertSame([52.25, 21.0], $warsaw->coordinates);
        self::assertSame('LMT', $warsaw->proleptic);
        self::assertEquals(
            new Observance('standard', 'CET', '+02:00', '+01:00', '1996-10-27T03:00:00', null, new Rule(10, -1, 'SU')),
            $warsaw->observances[array_key_last($warsaw->observances)],
        );
    }

    public function testZoneObjectsMirrorTheData(): void
    {
        $data = TimeZones::data()['zones'];
        foreach (TimeZones::allZoneIds() as $id) {
            $zone = TimeZones::zone($id);
            self::assertNotNull($zone);
            self::assertCount(count($data[$id]['observances']), $zone->observances, $id);
            foreach ($zone->observances as $i => $observance) {
                $expected = $data[$id]['observances'][$i];
                self::assertSame($expected['start'], $observance->start, $id);
                self::assertSame($expected['end'] ?? null, $observance->end, $id);
                self::assertSame($expected['rule']['month'] ?? null, $observance->rule?->month, $id);
                self::assertSame($expected['rule']['days'] ?? null, $observance->rule?->days, $id);
            }
        }
    }

    public function testEveryZoneHasItsIcsFile(): void
    {
        foreach (TimeZones::allZoneIds() as $id) {
            $text = self::ics($id);
            self::assertStringStartsWith("BEGIN:VCALENDAR\r\n", $text, $id);
            self::assertStringContainsString("\r\nTZID:{$id}\r\n", $text, $id);
        }
    }
}
