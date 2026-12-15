<?php

declare(strict_types=1);

namespace SebastianKrupinski\TimeZones\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use SebastianKrupinski\TimeZones\Observance;
use SebastianKrupinski\TimeZones\Rule;
use SebastianKrupinski\TimeZones\TimeZones;

final class TimeZonesTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function fixtures(): array
    {
        return json_decode((string) file_get_contents(__DIR__ . '/../fixtures/cases.json'), true, 512, JSON_THROW_ON_ERROR);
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
