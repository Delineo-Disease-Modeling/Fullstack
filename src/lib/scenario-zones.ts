// The zone picker of "Compare saved runs": the public zones, how many saved
// runs each has, and the choices of what to show. Pure functions (reading the
// zone list the site sends, filtering, ordering what is shown), so they are
// unit-testable via node:test. No React, no store, no network.

import { formatDuration } from './scenario-runs.ts';

export type ZoneEntry = {
  id: number;
  name: string;
  // The zone's listed size (its people), which can differ from the people a run
  // simulates in it; null when the site does not say.
  size: number | null;
  // How long a run over the zone lasts, in hours; null when not said.
  lengthHours: number | null;
  // A zone that is not ready has no runs.
  ready: boolean;
  createdAt: string | null;
};

/** How many saved runs a zone has: a number, or 'error' when it could not be counted; absent while counting. */
export type RunCounts = Readonly<Record<number, number | 'error' | undefined>>;

/** The filter box appears when more zones than this are listed. */
export const FILTER_FROM = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The zones of the site's list (`{data: [...]}`), in the order the site sends
 * them (newest first). An entry without a whole positive id is left out; a
 * zone listed twice is kept once; a zone with no usable name is called
 * "Zone <id>" (its saved runs must not vanish with its name); anything else the
 * site does not say is null rather than guessed.
 */
export function parseZoneList(payload: unknown): ZoneEntry[] {
  const data = isRecord(payload) ? payload.data : undefined;
  if (!Array.isArray(data)) return [];
  const zones: ZoneEntry[] = [];
  const seen = new Set<number>();
  for (const entry of Array.from(data)) {
    if (!isRecord(entry)) continue;
    const { id, name } = entry;
    if (
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    const { size, length, created_at: createdAt } = entry;
    zones.push({
      id,
      name:
        typeof name === 'string' && name.trim() !== ''
          ? name.trim()
          : `Zone ${id}`,
      size:
        typeof size === 'number' && Number.isSafeInteger(size) && size > 0
          ? size
          : null,
      lengthHours:
        typeof length === 'number' && Number.isFinite(length) && length > 0
          ? length
          : null,
      ready: entry.ready === true,
      createdAt: typeof createdAt === 'string' ? createdAt : null
    });
  }
  return zones;
}

/**
 * The zones whose name contains the text (any case), or whose number is exactly
 * it ("7" or "#7", as the number is shown in the list).
 */
export function filterZones(
  zones: readonly ZoneEntry[],
  query: string
): ZoneEntry[] {
  const text = query.trim().toLowerCase().replace(/^#\s*/, '');
  if (text === '') return [...zones];
  return zones.filter(
    (zone) => zone.name.toLowerCase().includes(text) || String(zone.id) === text
  );
}

/** "Size 54,042 · 30 days", leaving out what the site does not say. */
export function describeZone(zone: ZoneEntry): string {
  const parts: string[] = [];
  if (zone.size !== null) parts.push(`Size ${zone.size.toLocaleString('en-US')}`);
  if (zone.lengthHours !== null) parts.push(formatDuration(zone.lengthHours));
  return parts.join(' · ');
}

/** "created 9/22/2026", or '' when the site gives no date that can be read. */
export function describeCreated(createdAt: string | null): string {
  if (createdAt === null) return '';
  // A time with no zone is read as UTC, as the site writes them, and not in the
  // reader's own zone.
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(createdAt) || !/T/.test(createdAt);
  const date = new Date(hasZone ? createdAt : `${createdAt}Z`);
  return Number.isNaN(date.getTime())
    ? ''
    : `created ${date.toLocaleDateString('en-US', { timeZone: 'UTC' })}`;
}

/**
 * The zones to list: those whose saved runs have been counted (a zone appears
 * once counted and never disappears, so the list does not jump under the
 * reader), and that has some, unless `showEmpty`. A zone that could not be
 * counted is listed (it may have runs). A zone that is not ready has none and
 * is never counted.
 */
export function visibleZones(
  zones: readonly ZoneEntry[],
  counts: RunCounts,
  showEmpty: boolean
): ZoneEntry[] {
  return zones.filter((zone) => {
    const count = countOf(zone, counts);
    return count !== undefined && (showEmpty || count !== 0);
  });
}

/**
 * What stands where the list would be when no zone is listed. `matching` are the
 * zones the filter lets through; one of those can be missing from the list only
 * because it is still being counted or has no saved runs, which is not the same
 * as not matching.
 */
export function emptyListMessage(
  zones: readonly ZoneEntry[],
  matching: readonly ZoneEntry[],
  counts: RunCounts,
  query: string
): string {
  if (zones.length === 0) return 'The site lists no zones.';
  if (matching.length === 0) return 'No zone matches.';
  if (matching.some((zone) => countOf(zone, counts) === undefined)) {
    return 'Counting the saved runs...';
  }
  return query.trim() === ''
    ? 'No zone has saved runs yet.'
    : 'No matching zone has saved runs.';
}

/** How many zones are known to have no saved runs. */
export function emptyZoneCount(
  zones: readonly ZoneEntry[],
  counts: RunCounts
): number {
  return zones.filter((zone) => countOf(zone, counts) === 0).length;
}

/** The saved runs of a zone: 0 for a zone that is not ready, else what was counted. */
export function countOf(
  zone: ZoneEntry,
  counts: RunCounts
): number | 'error' | undefined {
  return zone.ready ? counts[zone.id] : 0;
}

/** "3 saved runs", "1 saved run", or what stands in for a count that is not known. */
export function describeRunCount(count: number | 'error' | undefined): string {
  if (count === undefined) return 'Counting...';
  if (count === 'error') return 'Could not count the runs';
  if (count === 0) return 'No saved runs';
  return `${count.toLocaleString('en-US')} saved ${count === 1 ? 'run' : 'runs'}`;
}

/** The address of a zone's page. */
export function zoneHref(zoneId: number): string {
  return `/simulator/scenarios?zone=${zoneId}`;
}
