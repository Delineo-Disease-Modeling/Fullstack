// "Compare saved runs": the saved runs of one zone put side by side, grouped by
// the settings they were run with, one dot per run. A run is one random draw,
// so the same settings can end with 0 or with thousands of new infections; the
// page therefore shows every run of a setting and how many there are, never one
// run alone as "the" answer. This module is the pure part: it reads one run's
// chart data (the `/chartdata` answer, about 180 KB, instead of the 5 MB map
// manifest), groups runs, and does the arithmetic of the chart's axis. No React,
// no store and no network, so it is unit-testable via node:test.

import {
  computeOutcomeStats,
  currentInfectionsAtPoint,
  diseaseTotalAtPoint
} from './chartdata-client.ts';
import { parseRunId } from './comparison-pair.ts';
import { interventionMarkers } from './intervention-markers.ts';
import {
  looksUnfinished,
  readRunOutcome,
  readSeededCount
} from './intervention-cost.ts';
import { FEW_INFECTIONS_PERCENT } from './no-spread.ts';
import type { ChartData, DataPoint } from './simulation-data.ts';

/** A saved run as the zone's run list gives it. */
export type SavedRun = {
  simId: number;
  name: string;
  createdAt: string | null;
};

/** One change of the settings, for example "Mask 40%, Self-isolation 40%". */
export type SettingStep = { time: number; text: string };

export type Outcome = 'none' | 'few' | 'spread';

export type RunSummary = {
  simId: number;
  name: string;
  createdAt: string | null;
  // People simulated: Susceptible plus the disease total at the first hour, the
  // same sum the comparison card starts from. It can differ from the zone's
  // listed size (the public zone 70 lists 54,042 and simulates 52,352).
  population: number;
  // People infected at the start. They are not counted as new infections.
  seeded: number;
  // The last hour the run's chart plots.
  lengthHours: number;
  newInfections: number;
  // The whole run as curves, one value per plotted hour of `times`: the people
  // newly infected so far (those infected at the start are not counted, so the
  // last value is `newInfections`) and the people infected at once.
  times: number[];
  newCurve: number[];
  activeCurve: number[];
  // The hour with the most people infected at once, and how many.
  peakHour: number;
  peakInfected: number;
  // The most people were infected in the last day of the run, so the epidemic
  // was still growing when the run ended and the "peak" is only where it stops.
  peakNotReached: boolean;
  // 'none': nobody was newly infected; 'few': fewer than the few-infections
  // share of the zone's people (the rule of the hotspot panel); else 'spread'.
  outcome: Outcome;
  // The settings the run recorded, or null when it does not record them.
  steps: SettingStep[] | null;
  // Ids of the places closed in the run ("Run with these disabled"), sorted;
  // empty when none or when the run does not say. Runs that closed different
  // places are different settings even when they closed the same number.
  closedIds: string[];
  // The recorded interventions as exact numbers (not the rounded words in
  // `steps`), so levels that differ in the fourth decimal are not one setting;
  // null when `steps` is.
  settingsKey: string | null;
  // The disease and its variants, for example "COVID-19 Delta"; '' when the run
  // does not say.
  virus: string;
  // The same, kept apart, so that a variant named with a comma is not read as
  // two variants.
  virusKey: string;
  // How the disease course was chosen ("auto", "required", "off"); '' when the
  // run does not say.
  dmpMode: string;
  // The "Random Seed" setting as the run records it ("random", or
  // "deterministic:<n>" for a fixed seed); '' when the run does not say.
  seedMode: string;
};

export type SummarizeResult =
  | { ok: true; summary: RunSummary }
  | { ok: false; reason: 'processing' | 'unreadable' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const SHARE_LEVELS = ['mask', 'vaccine', 'selfiso', 'lockdown'] as const;

// A row of `metadata.interventions` that can be trusted: a finite hour >= 0 and
// levels that are absent or finite numbers >= 0 (the four shares not above 1).
// This is the test intervention-markers applies to a row before it uses it; it
// is repeated here because that module drops a row it cannot read and says
// nothing, and a run with an unreadable row must not pass as "no intervention".
function isReadableRow(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const time = value.time;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    return false;
  }
  for (const key of [...SHARE_LEVELS, 'capacity'] as const) {
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
      return false;
    }
    if (key !== 'capacity' && raw > 1) return false;
  }
  return true;
}

/**
 * What changes, and from which hour, in the settings of a run; an empty list
 * for a run with no intervention. null when the run does not say (no list of
 * interventions, an empty one, or a row that cannot be read), because then the
 * run must not be grouped with the runs that really had none.
 */
export function readSteps(
  metadata: unknown,
  times: readonly number[]
): SettingStep[] | null {
  if (!isRecord(metadata) || !Array.isArray(metadata.interventions)) {
    return null;
  }
  const rows: unknown[] = Array.from(metadata.interventions);
  if (rows.length === 0 || !rows.every(isReadableRow)) {
    return null;
  }
  return interventionMarkers(metadata, times).map((marker) => ({
    time: marker.time,
    text: marker.text
  }));
}

const LEVEL_KEYS = ['mask', 'vaccine', 'selfiso', 'lockdown', 'capacity'] as const;
const LEVELS_OFF: readonly number[] = [0, 0, 0, 0, 1];

/**
 * The settings of a run as exact numbers: the hour and the five levels of each
 * point at which something changes, in the order the simulator applies them
 * (rows sorted by hour; of rows at the same hour the last one holds; the first
 * row holds from hour 0 whatever hour it carries; a row that changes nothing is
 * no change; a change after the last plotted hour has no effect and is left
 * out). Same rules as intervention-markers, but with the numbers as recorded:
 * its words round to 0.1% and to two decimals of a multiplier. null when the
 * run does not say, as in readSteps.
 */
export function readScheduleKey(
  metadata: unknown,
  times: readonly number[]
): string | null {
  if (!isRecord(metadata) || !Array.isArray(metadata.interventions)) {
    return null;
  }
  const raw: unknown[] = Array.from(metadata.interventions);
  if (raw.length === 0 || !raw.every(isReadableRow)) return null;
  const rows = (raw as Record<string, unknown>[])
    .map((row) => ({
      time: row.time as number,
      levels: LEVEL_KEYS.map((key, i) => {
        const value = row[key];
        return typeof value === 'number' ? value : LEVELS_OFF[i];
      })
    }))
    .sort((a, b) => a.time - b.time);
  const groups: (typeof rows)[] = [];
  for (const row of rows) {
    const group = groups[groups.length - 1];
    if (group && group[0].time === row.time) group.push(row);
    else groups.push([row]);
  }
  const lastOf = (group: typeof rows) => group[group.length - 1];
  const [earliest, ...later] = groups;
  const steps: { time: number; levels: number[] }[] = [];
  if (earliest[0].time > 0) {
    steps.push({ time: 0, levels: earliest[0].levels });
    steps.push({ time: earliest[0].time, levels: lastOf(earliest).levels });
  } else {
    steps.push({ time: 0, levels: lastOf(earliest).levels });
  }
  for (const group of later) {
    steps.push({ time: group[0].time, levels: lastOf(group).levels });
  }
  let last = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (Number.isFinite(time) && time > last) last = time;
  }
  let before: readonly number[] = LEVELS_OFF;
  const changes: string[] = [];
  for (const step of steps) {
    const changed = step.levels.some((value, i) => value !== before[i]);
    before = step.levels;
    if (changed && step.time <= last) {
      changes.push(`${step.time}:${step.levels.join(',')}`);
    }
  }
  return changes.join(';');
}

// The simulator writes the closed places as a list. Anything else there is not
// "none": what was closed is then unknown.
function closedPlacesUnreadable(metadata: unknown): boolean {
  if (!isRecord(metadata)) return false;
  const closed = metadata.disabled_poi_ids;
  return closed !== undefined && closed !== null && !Array.isArray(closed);
}

/**
 * What a run records about its model besides the interventions: which places
 * were closed, the disease with its variants, the DMP mode and the random seed
 * setting. Runs that differ in any of them are not the same setting. The
 * disease matrix is not recorded in a run's metadata, so it cannot be compared.
 */
export function readModel(metadata: unknown): {
  closedIds: string[];
  virus: string;
  virusKey: string;
  dmpMode: string;
  seedMode: string;
} {
  const record = isRecord(metadata) ? metadata : {};
  const closed = new Set<string>();
  if (Array.isArray(record.disabled_poi_ids)) {
    for (const id of Array.from(record.disabled_poi_ids)) {
      const name = String(id).trim();
      if (name !== '') closed.add(name);
    }
  }
  const disease =
    typeof record.disease_name === 'string' ? record.disease_name.trim() : '';
  const variants = Array.isArray(record.variants)
    ? Array.from(record.variants)
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
        .sort()
    : [];
  const behavior = record.random_seed_behavior;
  return {
    closedIds: [...closed].sort(),
    virus: [disease, variants.join(', ')].filter((part) => part !== '').join(' '),
    virusKey: JSON.stringify([disease, ...variants]),
    dmpMode: typeof record.dmp_mode === 'string' ? record.dmp_mode.trim() : '',
    seedMode:
      typeof behavior === 'string' && behavior.trim() !== ''
        ? behavior.trim()
        : record.randseed === true
          ? 'random'
          : record.randseed === false
            ? 'deterministic'
            : ''
  };
}

export function outcomeOf(newInfections: number, population: number): Outcome {
  if (newInfections === 0) return 'none';
  return newInfections * 100 < FEW_INFECTIONS_PERCENT * population
    ? 'few'
    : 'spread';
}

// The recovered and removed counts feed the peak (active = disease total minus
// them), and readRunOutcome does not check them: each must be a whole number
// from 0 to the people simulated, and together they cannot exceed the people
// who were ever infected at that hour.
function terminalStatesAreSound(
  iot: readonly unknown[],
  states: readonly unknown[],
  population: number
): boolean {
  for (let i = 0; i < states.length; i += 1) {
    const state = states[i] as Record<string, unknown>;
    let terminal = 0;
    for (const key of ['Recovered', 'Removed']) {
      const value = state[key];
      if (value === undefined) continue;
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > population
      ) {
        return false;
      }
      terminal += value;
    }
    if (terminal > diseaseTotalAtPoint(iot[i] as DataPoint)) return false;
  }
  return true;
}

/**
 * Whether the epidemic was still growing when the run ended: the most people
 * infected at once falls in the last day of the run AND there were more
 * infected at the end than a day before (or at the start, for a run shorter
 * than a day). A peak in the last day that is followed by a fall is a peak.
 * `active` is the number infected at once at each of `times`.
 */
export function isPeakPending(
  times: readonly number[],
  active: readonly number[]
): boolean {
  const last = times.length - 1;
  if (last < 0 || active.length !== times.length) return false;
  let peak = 0;
  let peakIndex = 0;
  for (let i = 0; i <= last; i += 1) {
    if (active[i] > peak) {
      peak = active[i];
      peakIndex = i;
    }
  }
  if (peak <= 0) return false;
  const dayBefore = times[last] - 24;
  if (!(times[peakIndex] > dayBefore)) return false;
  let reference = 0;
  for (let i = 0; i <= last; i += 1) {
    if (times[i] <= dayBefore) reference = i;
  }
  return active[last] > active[reference];
}

/**
 * One saved run from its `/chartdata` answer. The chart is checked by
 * readRunOutcome first (complete, consistent, initial infected stated), so a
 * truncated chart is "unreadable" and never a run with 0 new infections. A
 * chart with neither series yet is a run still being processed.
 */
export function summarizeRun(saved: SavedRun, chart: unknown): SummarizeResult {
  if (looksUnfinished(chart)) {
    return { ok: false, reason: 'processing' };
  }
  const outcome = readRunOutcome(chart);
  if (outcome === null || !isRecord(chart)) {
    return { ok: false, reason: 'unreadable' };
  }
  const states: unknown[] = Array.from(chart.states as unknown[]);
  const iot: unknown[] = Array.from(chart.iot as unknown[]);
  if (!terminalStatesAreSound(iot, states, outcome.population)) {
    return { ok: false, reason: 'unreadable' };
  }
  const stats = computeOutcomeStats(chart as unknown as ChartData);
  // With several variants a person who has had two of them is counted once per
  // variant in the disease total, so "infected at once" could pass the people
  // simulated; it is held at that number.
  const active = iot.map((point, i) =>
    Math.min(
      currentInfectionsAtPoint(point as DataPoint, states[i] as DataPoint),
      outcome.population
    )
  );
  const lengthHours = outcome.times[outcome.times.length - 1];
  const metadata = chart.metadata;
  // readRunOutcome has already required a stated, consistent count; this is the
  // same reader, so the number is the one it checked.
  const seeded = readSeededCount(metadata);
  if (seeded === null || closedPlacesUnreadable(metadata)) {
    return { ok: false, reason: 'unreadable' };
  }
  // Susceptible is a count at every hour (readRunOutcome checked it), so the
  // people newly infected so far is what is missing from the population.
  const newCurve = states.map((state) =>
    Math.max(
      0,
      outcome.population - (state as { Susceptible: number }).Susceptible - seeded
    )
  );
  return {
    ok: true,
    summary: {
      simId: saved.simId,
      name: saved.name,
      createdAt: saved.createdAt,
      population: outcome.population,
      seeded,
      lengthHours,
      newInfections: outcome.newInfections,
      times: outcome.times,
      newCurve,
      activeCurve: active,
      peakHour: stats.peakTimeHours,
      peakInfected: Math.min(stats.peakInfected, outcome.population),
      peakNotReached: isPeakPending(outcome.times, active),
      outcome: outcomeOf(outcome.newInfections, outcome.population),
      steps: readSteps(metadata, outcome.times),
      settingsKey: readScheduleKey(metadata, outcome.times),
      ...readModel(metadata)
    }
  };
}

// ---------------------------------------------------------------- grouping

export type RunGroup = {
  key: string;
  steps: SettingStep[] | null;
  seeded: number;
  lengthHours: number;
  population: number;
  closedIds: string[];
  virus: string;
  virusKey: string;
  dmpMode: string;
  seedMode: string;
  // Fewest new infections first; ties by run number.
  runs: RunSummary[];
  n: number;
  min: number;
  max: number;
  // Only for three or more runs; two runs have no middle worth quoting. Not
  // rounded: the middle of four runs can be a half. null too for runs whose
  // settings are not recorded: they may not be runs of one setting.
  median: number | null;
};

/** Runs with the same key were run with the same settings. */
export function groupKey(run: RunSummary): string {
  const settings =
    run.steps === null || run.settingsKey === null
      ? 'not recorded'
      : run.settingsKey;
  return JSON.stringify([
    settings,
    run.seeded,
    run.lengthHours,
    run.population,
    run.closedIds,
    run.virusKey,
    run.dmpMode,
    run.seedMode
  ]);
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(1)));
}

/** The settings of a group in words. */
export function settingsLabel(steps: SettingStep[] | null): string {
  if (steps === null) return 'Interventions not recorded';
  if (steps.length === 0) return 'No intervention';
  return steps
    .map(
      (step) =>
        `${step.time <= 0 ? 'From the start' : `From hour ${formatNumber(step.time)}`}: ${step.text}`
    )
    .join('; then ');
}

/** The middle of values sorted from least to most; the mean of the two middle ones for an even count. */
export function medianOfSorted(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function firstTime(group: RunGroup): number {
  return group.steps !== null && group.steps.length > 0
    ? group.steps[0].time
    : -1;
}

// No intervention first, then by the hour the first change starts and by the
// words, and the runs that do not record their settings last.
function compareGroups(a: RunGroup, b: RunGroup): number {
  const rank = (group: RunGroup) =>
    group.steps === null
      ? 2
      : group.steps.length === 0 && group.closedIds.length === 0
        ? 0
        : 1;
  return (
    rank(a) - rank(b) ||
    firstTime(a) - firstTime(b) ||
    settingsLabel(a.steps).localeCompare(settingsLabel(b.steps)) ||
    a.closedIds.length - b.closedIds.length ||
    a.closedIds.join(',').localeCompare(b.closedIds.join(',')) ||
    a.seeded - b.seeded ||
    a.lengthHours - b.lengthHours ||
    a.population - b.population ||
    a.virus.localeCompare(b.virus) ||
    a.dmpMode.localeCompare(b.dmpMode) ||
    a.seedMode.localeCompare(b.seedMode) ||
    a.key.localeCompare(b.key)
  );
}

export function groupRuns(runs: readonly RunSummary[]): RunGroup[] {
  const byKey = new Map<string, RunSummary[]>();
  for (const run of runs) {
    const key = groupKey(run);
    const list = byKey.get(key);
    if (list) list.push(run);
    else byKey.set(key, [run]);
  }
  const groups: RunGroup[] = [];
  for (const [key, list] of byKey) {
    const sorted = [...list].sort(
      (a, b) => a.newInfections - b.newInfections || a.simId - b.simId
    );
    const values = sorted.map((run) => run.newInfections);
    const first = sorted[0];
    groups.push({
      key,
      steps: first.steps,
      seeded: first.seeded,
      lengthHours: first.lengthHours,
      population: first.population,
      closedIds: first.closedIds,
      virus: first.virus,
      virusKey: first.virusKey,
      dmpMode: first.dmpMode,
      seedMode: first.seedMode,
      runs: sorted,
      n: sorted.length,
      min: values[0],
      max: values[values.length - 1],
      median:
        sorted.length >= 3 && first.steps !== null
          ? medianOfSorted(values)
          : null
    });
  }
  return groups.sort(compareGroups);
}

export type Varies = {
  seeded: boolean;
  length: boolean;
  population: boolean;
  virus: boolean;
  dmpMode: boolean;
  seedMode: boolean;
};

/** What differs from group to group besides the interventions. */
export function variesAcross(groups: readonly RunGroup[]): Varies {
  const distinct = (pick: (group: RunGroup) => number | string) =>
    new Set(groups.map(pick)).size > 1;
  return {
    seeded: distinct((group) => group.seeded),
    length: distinct((group) => group.lengthHours),
    population: distinct((group) => group.population),
    virus: distinct((group) => group.virus),
    dmpMode: distinct((group) => group.dmpMode),
    seedMode: distinct((group) => group.seedMode)
  };
}

export function formatDuration(hours: number): string {
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  const shown = formatNumber(hours);
  return `${shown} ${shown === '1' ? 'hour' : 'hours'}`;
}

export function formatInfectedAtStart(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'} infected at the start`;
}

export function formatPeopleSimulated(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'} simulated`;
}

/**
 * The title of a row: its settings, plus whatever else differs between the rows
 * of the page (the length, the people infected at the start, the number of
 * people simulated). What is the same for every row is said once above.
 */
export function rowTitle(group: RunGroup, varies: Varies): string {
  const parts: string[] = [];
  // Closed places are a setting, so they are always said, with their ids when
  // there are few (two rows that closed different places are told apart).
  if (group.closedIds.length > 0) {
    const count = group.closedIds.length;
    const ids = group.closedIds.slice(0, 3).join(', ');
    parts.push(
      `${count.toLocaleString('en-US')} ${count === 1 ? 'place' : 'places'} closed (${count === 1 ? 'id' : 'ids'} ${ids}${count > 3 ? ', ...' : ''})`
    );
  }
  if (varies.virus && group.virus !== '') parts.push(group.virus);
  if (varies.dmpMode && group.dmpMode !== '') {
    parts.push(`DMP mode ${group.dmpMode}`);
  }
  if (varies.seedMode && group.seedMode !== '') {
    parts.push(group.seedMode === 'random' ? 'random seed' : 'fixed seed');
  }
  if (varies.length) parts.push(formatDuration(group.lengthHours));
  if (varies.seeded) parts.push(formatInfectedAtStart(group.seeded));
  if (varies.population) {
    parts.push(formatPeopleSimulated(group.population));
  }
  const label = settingsLabel(group.steps);
  return parts.length === 0 ? label : `${label} · ${parts.join(' · ')}`;
}

/** What every row has in common, or null for what differs. */
export function commonFacts(groups: readonly RunGroup[]): {
  lengthHours: number | null;
  seeded: number | null;
  population: number | null;
  virus: string | null;
} {
  const varies = variesAcross(groups);
  const first = groups[0];
  return {
    lengthHours: first && !varies.length ? first.lengthHours : null,
    seeded: first && !varies.seeded ? first.seeded : null,
    population: first && !varies.population ? first.population : null,
    virus: first && !varies.virus && first.virus !== '' ? first.virus : null
  };
}

/**
 * The title of every row, by group key. When two rows would carry the same
 * title (settings that differ only in numbers the title rounds away), they are
 * numbered, so that no two rows look like one setting.
 */
export function rowTitles(
  groups: readonly RunGroup[],
  varies: Varies
): Map<string, string> {
  const base = groups.map((group) => rowTitle(group, varies));
  const total = new Map<string, number>();
  for (const title of base) total.set(title, (total.get(title) ?? 0) + 1);
  const seen = new Map<string, number>();
  const titles = new Map<string, string>();
  groups.forEach((group, i) => {
    const title = base[i];
    if ((total.get(title) ?? 0) > 1) {
      const number = (seen.get(title) ?? 0) + 1;
      seen.set(title, number);
      titles.set(group.key, `${title} · variant ${number}`);
    } else {
      titles.set(group.key, title);
    }
  });
  return titles;
}

/** A median as a number: whole, or with one decimal when it is a half. */
export function formatMedian(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

// -------------------------------------------------------------------- axis

// More people than any zone has; the axis never goes beyond it.
const AXIS_LIMIT = 1e12;

/**
 * The axis maximum: the smallest of 1, 2 or 5 times a power of ten, at least
 * 10, that holds `maxValue`. A power of ten alone would leave most of the width
 * empty when the largest count is, say, 1,400.
 */
export function axisMaxFor(maxValue: number): number {
  // A count that is not a number, or beyond any zone, gets the nearest sane axis
  // (the loop below would not end for NaN or for a value past the largest double).
  if (!Number.isFinite(maxValue) || maxValue <= 10) return 10;
  if (maxValue >= AXIS_LIMIT) return AXIS_LIMIT;
  let decade = 10;
  for (;;) {
    for (const step of [1, 2, 5]) {
      if (step * decade >= maxValue) return step * decade;
    }
    decade *= 10;
  }
}

/** 0, 1, 10, 100 ... the powers of ten that fit in the axis. */
export function axisTicks(axisMax: number): number[] {
  if (!Number.isFinite(axisMax)) return [0, 1];
  const ticks = [0, 1];
  for (let tick = 10; tick <= axisMax; tick *= 10) ticks.push(tick);
  return ticks;
}

/**
 * Where a count sits on the axis, 0 at the left edge and 1 at the right. The
 * scale is log10(1 + count): a log scale on which zero still has a place.
 */
export function axisPosition(value: number, axisMax: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(axisMax) || axisMax <= 0) {
    return 0;
  }
  const clamped = Math.min(Math.max(value, 0), axisMax);
  return Math.log10(1 + clamped) / Math.log10(1 + axisMax);
}

/** The room one dot needs along the axis, in pixels (a dot is 14 px wide). */
export const DOT_SPACING_PX = 16;

/**
 * The smallest share of the track's width two dots on one lane may be apart,
 * from the track's width in pixels, so that dots never overlap on a narrow
 * track. A track of unknown or zero width asks for the whole width.
 */
export function minLaneGap(trackWidthPx: number): number {
  if (!Number.isFinite(trackWidthPx) || trackWidthPx <= DOT_SPACING_PX) return 1;
  return DOT_SPACING_PX / trackWidthPx;
}

/**
 * Dots of one row that would overlap go on different lanes. `positions` are
 * axis positions in the order of the runs; a dot takes the first lane whose
 * last dot is at least `minGap` to its left.
 */
export function assignLanes(
  positions: readonly number[],
  minGap: number
): { lanes: number[]; count: number } {
  const order = positions
    .map((position, index) => ({ position, index }))
    .sort((a, b) => a.position - b.position || a.index - b.index);
  const lastOfLane: number[] = [];
  const lanes = new Array<number>(positions.length).fill(0);
  for (const { position, index } of order) {
    let lane = lastOfLane.findIndex((last) => position - last >= minGap);
    if (lane === -1) {
      lane = lastOfLane.length;
      lastOfLane.push(position);
    } else {
      lastOfLane[lane] = position;
    }
    lanes[index] = lane;
  }
  return { lanes, count: lastOfLane.length };
}

// ------------------------------------------------------------ the web address

/** Runs read at a time, and how many more each "Show more" adds. */
export const PAGE_STEP = 30;
/** Run numbers a web address may name. */
export const MAX_EXPLICIT_RUNS = 60;

export type ScenarioTarget =
  | { kind: 'none' }
  | { kind: 'zone'; zoneId: number }
  | { kind: 'runs'; simIds: number[] }
  | { kind: 'invalid'; message: string };

/**
 * `?runs=1,2,3` names runs (also runs that are not saved), `?zone=70` names a
 * zone whose saved runs are listed. When both are given, `runs` wins. Anything
 * else in the address is refused with a message, never guessed.
 */
export function parseScenarioTarget(
  zone: string | null | undefined,
  runs: string | null | undefined
): ScenarioTarget {
  if (runs !== null && runs !== undefined && runs.trim() !== '') {
    const ids: number[] = [];
    for (const part of runs.split(',')) {
      const id = parseRunId(part.trim());
      if (id === null) {
        return {
          kind: 'invalid',
          message: 'The run numbers must be whole numbers separated by commas.'
        };
      }
      if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length > MAX_EXPLICIT_RUNS) {
      return {
        kind: 'invalid',
        message: `At most ${MAX_EXPLICIT_RUNS} runs can be named at a time.`
      };
    }
    return { kind: 'runs', simIds: ids };
  }
  if (zone !== null && zone !== undefined && zone.trim() !== '') {
    const zoneId = parseRunId(zone.trim());
    if (zoneId === null) {
      return {
        kind: 'invalid',
        message: 'The zone number must be a whole number.'
      };
    }
    return { kind: 'zone', zoneId };
  }
  return { kind: 'none' };
}

/** A string that changes when the target changes, for effect dependencies. */
export function targetKey(target: ScenarioTarget): string {
  switch (target.kind) {
    case 'zone':
      return `zone:${target.zoneId}`;
    case 'runs':
      return `runs:${target.simIds.join(',')}`;
    case 'invalid':
      return `invalid:${target.message}`;
    default:
      return 'none';
  }
}
