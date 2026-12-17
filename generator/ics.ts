/**
 * Renders a zone entry of timezones.json as a complete iCalendar file for
 * data/zones/<id>.ics, around the VTIMEZONE the TypeScript wrapper renders.
 */

import type { ZoneEntry } from '../ts/src/types.ts';
import { contentLines, renderVtimezone, rruleText, type VtimezoneOptions } from '../ts/src/vtimezone.ts';

export { rruleText };

/** A complete iCalendar file holding the zone's VTIMEZONE */
export function renderVcalendar(id: string, zone: ZoneEntry, tzdb: string, options: VtimezoneOptions = {}): string {
  return contentLines(['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//sebastiankrupinski/timezones//NONSGML tzdb ${tzdb}//EN`])
    + renderVtimezone(id, zone, options)
    + contentLines(['END:VCALENDAR']);
}
