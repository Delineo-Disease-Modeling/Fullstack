// Where infections happen, by kind of setting: the by-day counts of a run
// (home, and every place) folded into a dozen broad groups (place-groups.ts),
// plus the numbers a reader needs to judge a group: how many places it has,
// how much each place contributed, and which single place contributed most.
// Pure functions over the DailyIncidence the heatmap already loads, so they are
// unit-testable and add no request of their own.
//
// A group's total says little without its size. A group of two places can top
// a small town's list because one of them was seeded or is large, so every row
// carries `places`, `perPlace` and `biggest` beside the total.

import type { DailyIncidence, HeatPlace } from './daily-incidence.ts';
import { incidenceFor } from './hotspot-window.ts';
import {
  PLACE_GROUPS,
  type PlaceGroupId,
  placeGroupById,
  placeGroupOf
} from './place-groups.ts';

export type SettingKey = 'home' | PlaceGroupId;

// What toHeatPlaces writes for a place that has no category.
const NO_CATEGORY = 'Uncategorized';

// How well a run's place categories fit the grouping table:
// 'grouped' when at least one place lands in a group of its own, 'unrecognized'
// when places have category names but none of them is in the table, 'none'
// when no place has a category at all.
export type CategoryCoverage = 'grouped' | 'unrecognized' | 'none';

export function categoryCoverage(
  catalog: readonly HeatPlace[]
): CategoryCoverage {
  let anyName = false;
  for (const place of catalog) {
    if (placeGroupOf(place.category) !== 'other') return 'grouped';
    const name = place.category.trim();
    if (name !== '' && name !== NO_CATEGORY) anyName = true;
  }
  return anyName ? 'unrecognized' : 'none';
}

export type BiggestPlace = {
  id: string;
  label: string;
  total: number;
};

export type SettingRow = {
  key: SettingKey;
  label: string;
  // New infections in each day column, in column order.
  perDay: number[];
  total: number;
  // Places of this group in the run (0 for home).
  places: number;
  // total / places; null for home and for a group without places.
  perPlace: number | null;
  // The place of this group with the most infections over the whole run; null
  // for home and for a group in which no place had one. Ties go to the place
  // listed first.
  biggest: BiggestPlace | null;
};

export type SettingsSummary = {
  // Number of day columns.
  days: number;
  // Home first (only when the run records home counts), then every group that
  // has at least one place, in the order of PLACE_GROUPS.
  rows: SettingRow[];
  hasHome: boolean;
  // Every infection counted: home plus every place.
  total: number;
};

/**
 * Fold a run's by-day counts into settings. A place id listed twice is counted
 * once (the first listing), so the rows always add up to the days' own totals.
 */
export function summarizeSettings(
  daily: DailyIncidence,
  catalog: readonly HeatPlace[]
): SettingsSummary {
  const days = daily.days.length;
  const groups = new Map<
    PlaceGroupId,
    {
      perDay: number[];
      places: number;
      biggest: BiggestPlace | null;
    }
  >();

  const seen = new Set<string>();
  for (const place of catalog) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    const id = placeGroupOf(place.category);
    let group = groups.get(id);
    if (!group) {
      group = {
        perDay: new Array<number>(days).fill(0),
        places: 0,
        biggest: null
      };
      groups.set(id, group);
    }
    group.places += 1;
    let placeTotal = 0;
    for (let day = 0; day < days; day += 1) {
      const value = incidenceFor(daily.days[day].places, place.id);
      group.perDay[day] += value;
      placeTotal += value;
    }
    if (
      placeTotal > 0 &&
      (group.biggest === null || placeTotal > group.biggest.total)
    ) {
      group.biggest = { id: place.id, label: place.label, total: placeTotal };
    }
  }

  const rows: SettingRow[] = [];
  let total = 0;
  if (daily.hasHome) {
    const perDay = daily.days.map((day) => day.home ?? 0);
    const homeTotal = perDay.reduce((sum, value) => sum + value, 0);
    rows.push({
      key: 'home',
      label: 'At home',
      perDay,
      total: homeTotal,
      places: 0,
      perPlace: null,
      biggest: null
    });
    total += homeTotal;
  }
  for (const definition of PLACE_GROUPS) {
    const group = groups.get(definition.id);
    if (!group) continue;
    const groupTotal = group.perDay.reduce((sum, value) => sum + value, 0);
    rows.push({
      key: definition.id,
      label: definition.label,
      perDay: group.perDay,
      total: groupTotal,
      places: group.places,
      perPlace: group.places > 0 ? groupTotal / group.places : null,
      biggest: group.biggest
    });
    total += groupTotal;
  }
  return { days, rows, hasHome: daily.hasHome, total };
}

// Most group series drawn on their own; the rest are added up as one. With
// home and that "rest" series this is at most seven colours: eight is the most
// a chart can tell apart, and past five or six a stack needs a legend and a
// table beside it (the key table under the chart is both).
export const MAX_GROUP_SERIES = 5;

export type SeriesKey = SettingKey | 'rest';

export type SeriesPlan = {
  // Bottom to top: home, then the groups with the most infections, then "rest".
  keys: SeriesKey[];
  // The groups added up into "rest" (empty when there is no such series).
  folded: PlaceGroupId[];
};

export const REST_LABEL = 'All other settings';

/**
 * Which series to draw, chosen from the total of every summary given, so that
 * two runs compared side by side show the same series in the same order (a
 * setting never changes colour between them). Home is a series when any run
 * records it and it had infections; groups are ranked by their combined total,
 * ties by the order of PLACE_GROUPS. A single group is never folded away on its
 * own: "rest" only exists when two or more groups are folded into it.
 */
export function chooseSeries(
  summaries: readonly SettingsSummary[],
  maxGroups: number = MAX_GROUP_SERIES
): SeriesPlan {
  const totals = new Map<SettingKey, number>();
  for (const summary of summaries) {
    for (const row of summary.rows) {
      totals.set(row.key, (totals.get(row.key) ?? 0) + row.total);
    }
  }
  const keys: SeriesKey[] = [];
  if ((totals.get('home') ?? 0) > 0) keys.push('home');

  const ranked = PLACE_GROUPS.map((group, order) => ({
    id: group.id,
    order,
    total: totals.get(group.id) ?? 0
  }))
    .filter((entry) => entry.total > 0)
    .sort(
      (left, right) => right.total - left.total || left.order - right.order
    );

  const limit = Math.max(0, Math.floor(maxGroups));
  let shown = ranked.slice(0, limit);
  let folded = ranked.slice(limit);
  if (folded.length === 1) {
    shown = ranked;
    folded = [];
  }
  keys.push(...shown.map((entry) => entry.id));
  if (folded.length > 0) keys.push('rest');
  return { keys, folded: folded.map((entry) => entry.id) };
}

export type StackSeries = {
  key: SeriesKey;
  label: string;
  perDay: number[];
  total: number;
};

/** One run's days as the series of a plan (zeros where the run has none). */
export function stackSeries(
  summary: SettingsSummary,
  plan: SeriesPlan
): StackSeries[] {
  const byKey = new Map(summary.rows.map((row) => [row.key, row]));
  const folded = new Set<SettingKey>(plan.folded);
  return plan.keys.map((key) => {
    if (key === 'rest') {
      const perDay = new Array<number>(summary.days).fill(0);
      for (const row of summary.rows) {
        if (!folded.has(row.key)) continue;
        row.perDay.forEach((value, day) => {
          perDay[day] += value;
        });
      }
      return {
        key,
        label: REST_LABEL,
        perDay,
        total: perDay.reduce((sum, value) => sum + value, 0)
      };
    }
    const row = byKey.get(key);
    const perDay = row ? row.perDay : new Array<number>(summary.days).fill(0);
    return {
      key,
      label: key === 'home' ? 'At home' : placeGroupById(key).label,
      perDay,
      total: row ? row.total : 0
    };
  });
}

/**
 * Each series as a share of its day's total, 0 to 1. A day without any
 * infection has no shares (all zero), not an even split.
 */
export function dayShares(series: readonly StackSeries[]): number[][] {
  const days = series.length > 0 ? series[0].perDay.length : 0;
  const dayTotals = new Array<number>(days).fill(0);
  for (const entry of series) {
    entry.perDay.forEach((value, day) => {
      dayTotals[day] += value;
    });
  }
  return series.map((entry) =>
    entry.perDay.map((value, day) =>
      dayTotals[day] > 0 ? value / dayTotals[day] : 0
    )
  );
}

/** The rows of the key table: biggest total first, ties in table order. */
export function rankRows(summary: SettingsSummary): SettingRow[] {
  return summary.rows
    .map((row, order) => ({ row, order }))
    .sort(
      (left, right) =>
        right.row.total - left.row.total || left.order - right.order
    )
    .map((entry) => entry.row);
}

/**
 * A share as text: whole percent, "<1%" for a share above zero that would
 * round to nothing, and "0%" only for exactly none. null (no total to take a
 * share of) gives an empty string.
 */
export function formatShare(part: number, whole: number): string {
  if (!(whole > 0) || !(part >= 0)) return '';
  if (part === 0) return '0%';
  // part * 100 first, then one division: for whole numbers 57 of 200 is
  // exactly 28.5 (57 / 200 * 100 is 28.499999999999996) and rounds up.
  const percent = (part * 100) / whole;
  return percent < 0.5 ? '<1%' : `${Math.round(percent)}%`;
}

export type MixHeadline = {
  total: number;
  // The group of places with the most infections; null when no place had one.
  topGroup: { label: string; total: number; share: string } | null;
};

/** The numbers behind the one-line summary above the chart. */
export function describeMix(summary: SettingsSummary): MixHeadline {
  let top: SettingRow | null = null;
  for (const row of summary.rows) {
    if (row.key === 'home' || row.total <= 0) continue;
    if (top === null || row.total > top.total) top = row;
  }
  return {
    total: summary.total,
    topGroup: top
      ? {
          label: top.label,
          total: top.total,
          share: formatShare(top.total, summary.total)
        }
      : null
  };
}

export type SettingChange = {
  key: SettingKey;
  label: string;
  // Places of this group (0 for home); the two runs list the same places.
  places: number;
  reference: number;
  primary: number;
  // Primary minus reference, so a reduction is negative.
  change: number;
};

/**
 * The two runs setting by setting: the baseline (reference) against the run
 * with interventions (primary). Home is compared only when both runs record
 * it. Null when the two summaries do not cover the same number of days, which
 * a comparison of two runs on the same frame grid never has.
 */
export function compareSettings(
  reference: SettingsSummary,
  primary: SettingsSummary
): SettingChange[] | null {
  if (reference.days !== primary.days) return null;
  const primaryByKey = new Map(primary.rows.map((row) => [row.key, row]));
  const changes: SettingChange[] = [];
  for (const row of reference.rows) {
    const other = primaryByKey.get(row.key);
    if (!other) continue;
    changes.push({
      key: row.key,
      label: row.label,
      places: Math.max(row.places, other.places),
      reference: row.total,
      primary: other.total,
      change: other.total - row.total
    });
  }
  return changes;
}

/**
 * Day by day change of each series: primary minus reference. Both lists must
 * come from the same plan (same keys in the same order); otherwise null.
 */
export function changeSeries(
  reference: readonly StackSeries[],
  primary: readonly StackSeries[]
): StackSeries[] | null {
  if (reference.length !== primary.length) return null;
  const changed: StackSeries[] = [];
  for (let index = 0; index < reference.length; index += 1) {
    const before = reference[index];
    const after = primary[index];
    if (before.key !== after.key) return null;
    if (before.perDay.length !== after.perDay.length) return null;
    const perDay = after.perDay.map((value, day) => value - before.perDay[day]);
    changed.push({
      key: before.key,
      label: before.label,
      perDay,
      total: after.total - before.total
    });
  }
  return changed;
}

/** The tallest day over every series of the given lists (the shared y limit). */
export function tallestDay(
  ...lists: ReadonlyArray<readonly StackSeries[]>
): number {
  let tallest = 0;
  for (const series of lists) {
    const days = series.length > 0 ? series[0].perDay.length : 0;
    for (let day = 0; day < days; day += 1) {
      let sum = 0;
      for (const entry of series) sum += entry.perDay[day] ?? 0;
      if (sum > tallest) tallest = sum;
    }
  }
  return tallest;
}

/** A change with its sign: "+3", "−4" (a real minus sign), "0". */
export function formatChange(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value > 0) return `+${value.toLocaleString('en-US')}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString('en-US')}`;
  return '0';
}

/**
 * A change relative to its reference as text: "+12%", "−8%", "0%"; "+<1%" or
 * "−<1%" for a change that would round to nothing; an empty string when there
 * is no reference to compare with (a reference of zero has no percentage).
 * Takes the two whole numbers, not a ratio, so a change of exactly half a
 * percent rounds up like formatShare does.
 */
export function formatPercentChange(change: number, reference: number): string {
  if (!Number.isFinite(change) || !(reference > 0)) return '';
  if (change === 0) return '0%';
  const sign = change > 0 ? '+' : '−';
  const magnitude = (Math.abs(change) * 100) / reference;
  return magnitude < 0.5 ? `${sign}<1%` : `${sign}${Math.round(magnitude)}%`;
}
