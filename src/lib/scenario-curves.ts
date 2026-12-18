// The curves of "Compare saved runs": for each setting, how the infections grew
// over time in every run of that setting, as a band from the lowest to the
// highest run with the median run's curve in it. A run is one random draw, so
// the band is what shows how far runs of the same settings can differ over
// time, not only at the end. Pure functions (the data of a run's curves and
// the geometry of the small charts), so they are unit-testable via node:test.
// No React and no store.

import { axisMaxFor, medianOfSorted, type RunGroup } from './scenario-runs.ts';

/** 'new': people newly infected so far; 'active': people infected at once. */
export type Metric = 'new' | 'active';

export const METRIC_LABELS: Record<Metric, string> = {
  new: 'New infections so far',
  active: 'Infected at once'
};

export type GroupCurves = {
  // The hours the curves are drawn at, the same for every run of the group.
  times: number[];
  // One curve per run, in the order of `group.runs`.
  runs: { simId: number; values: number[] }[];
  // At each hour: the fewest, the most, and the middle of the runs' values.
  min: number[];
  max: number[];
  median: number[];
};

function curveOf(
  run: RunGroup['runs'][number],
  metric: Metric
): readonly number[] {
  return metric === 'new' ? run.newCurve : run.activeCurve;
}

function sameTimes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((time, i) => time === b[i]);
}

/**
 * The curves of one setting. null when they cannot be drawn together: no
 * hours, or the runs of the group were not plotted at the same hours (then one
 * band would pair values of different hours), or a curve that does not have one
 * finite value for each hour.
 */
export function buildGroupCurves(
  group: RunGroup,
  metric: Metric
): GroupCurves | null {
  const first = group.runs[0];
  if (!first || first.times.length === 0) return null;
  const times = first.times;
  for (const run of group.runs) {
    const values = curveOf(run, metric);
    if (
      !sameTimes(run.times, times) ||
      values.length !== times.length ||
      !values.every((value) => Number.isFinite(value))
    ) {
      return null;
    }
  }
  const min: number[] = [];
  const max: number[] = [];
  const median: number[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const here = group.runs
      .map((run) => curveOf(run, metric)[i])
      .sort((a, b) => a - b);
    min.push(here[0]);
    max.push(here[here.length - 1]);
    median.push(medianOfSorted(here));
  }
  return {
    times,
    runs: group.runs.map((run) => ({
      simId: run.simId,
      values: [...curveOf(run, metric)]
    })),
    min,
    max,
    median
  };
}

/**
 * The setting to hold up against the others: the runs with no intervention and
 * no closed places, the same people infected at the start, length, people
 * simulated, disease, DMP mode and random seed setting, when there are three or
 * more of them. null for that group itself and when there is none.
 */
export function referenceGroup(
  groups: readonly RunGroup[],
  group: RunGroup
): RunGroup | null {
  for (const other of groups) {
    if (
      other !== group &&
      other.steps !== null &&
      other.steps.length === 0 &&
      other.closedIds.length === 0 &&
      other.n >= 3 &&
      other.seeded === group.seeded &&
      other.lengthHours === group.lengthHours &&
      other.population === group.population &&
      other.virusKey === group.virusKey &&
      other.dmpMode === group.dmpMode &&
      other.seedMode === group.seedMode
    ) {
      return other;
    }
  }
  return null;
}

// ---------------------------------------------------------------- geometry

export type Plot = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

/** The drawing area of one small chart, in SVG units. */
export const PLOT: Plot = {
  width: 320,
  height: 190,
  left: 48,
  right: 10,
  top: 10,
  bottom: 26
};

/** Runs up to this many get a line each; more are only a band and a median. */
export const MAX_RUN_LINES = 12;
/** A curve is drawn with at most this many points. */
export const MAX_POINTS = 160;

/** The most infections of any run at any hour, for a shared axis. */
export function largestValue(curves: readonly (GroupCurves | null)[]): number {
  let largest = 0;
  for (const curve of curves) {
    if (!curve) continue;
    for (const value of curve.max) if (value > largest) largest = value;
  }
  return largest;
}

/** 0, half and the top of the axis. */
export function yTicks(top: number): number[] {
  return [0, top / 2, top];
}

/** Whole days to hours at a step that leaves about six marks. */
export function dayTicks(lengthHours: number): number[] {
  if (!Number.isFinite(lengthHours) || lengthHours <= 0) return [0];
  const days = lengthHours / 24;
  let step = [1, 2, 5, 7, 14, 30, 60, 90, 180, 365].find(
    (candidate) => days / candidate <= 6
  );
  if (step === undefined) {
    // Longer than six years: whole years, doubling until about six marks.
    step = 365;
    while (days / step > 6) step *= 2;
  }
  const ticks: number[] = [];
  for (let day = 0; day * 24 <= lengthHours; day += step) {
    ticks.push(day * 24);
  }
  return ticks;
}

/** A pixel x for an hour, 0 at the left of the plot and `lengthHours` at the right. */
export function xOf(hour: number, lengthHours: number, plot: Plot = PLOT): number {
  const inner = plot.width - plot.left - plot.right;
  const share =
    lengthHours > 0 && Number.isFinite(hour)
      ? Math.min(Math.max(hour / lengthHours, 0), 1)
      : 0;
  return plot.left + share * inner;
}

/** A pixel y for a count, 0 at the bottom of the plot and `top` at the top. */
export function yOf(value: number, top: number, plot: Plot = PLOT): number {
  const inner = plot.height - plot.top - plot.bottom;
  const share =
    top > 0 && Number.isFinite(value)
      ? Math.min(Math.max(value / top, 0), 1)
      : 0;
  return plot.top + (1 - share) * inner;
}

/**
 * Which points of a curve to draw when it has more than `maxPoints`: the first
 * and the last, and in each of equal stretches of the curve its lowest and its
 * highest point. Spreading the points evenly could skip a one-hour peak that
 * still sets the height of the chart; this cannot. At most `maxPoints` indexes,
 * in order. A curve of up to `maxPoints` points is drawn whole.
 */
export function envelopeIndexes(
  values: readonly number[],
  maxPoints: number = MAX_POINTS
): number[] {
  const length = values.length;
  if (length === 0) return [];
  if (length <= maxPoints || maxPoints < 4) {
    return Array.from({ length }, (_, i) => i);
  }
  const stretches = Math.floor((maxPoints - 2) / 2);
  const chosen = new Set<number>([0, length - 1]);
  for (let k = 0; k < stretches; k += 1) {
    const start = Math.floor((k * length) / stretches);
    const end = Math.floor(((k + 1) * length) / stretches);
    let lowest = start;
    let highest = start;
    for (let i = start + 1; i < end; i += 1) {
      if (values[i] < values[lowest]) lowest = i;
      if (values[i] > values[highest]) highest = i;
    }
    chosen.add(lowest);
    chosen.add(highest);
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * One set of points for curves drawn against each other (the edges of a band,
 * the median in it, the runs): every index any of them keeps. Drawn at the same
 * hours, the straight lines between the points keep the curves' order, so the
 * median or a run cannot leave the band between two points.
 */
export function sharedIndexes(
  curves: readonly (readonly number[])[],
  maxPoints: number = MAX_POINTS
): number[] {
  const chosen = new Set<number>();
  for (const values of curves) {
    for (const index of envelopeIndexes(values, maxPoints)) chosen.add(index);
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * The points each chart is drawn at, in the order of `charts`: one set for all
 * the charts on the same hours, from every curve any of them draws (`withRuns`
 * says which draw their runs). So the lines of a chart keep their order, and the
 * dashed median copied into another chart looks exactly as in its own. [] for a
 * chart that is not drawn.
 */
export function drawnIndexes(
  charts: readonly (GroupCurves | null)[],
  withRuns: readonly boolean[]
): number[][] {
  const curvesByHours = new Map<string, number[][]>();
  const hoursOf = charts.map((chart) => (chart ? chart.times.join(',') : null));
  charts.forEach((chart, i) => {
    const hours = hoursOf[i];
    if (!chart || hours === null) return;
    const list = curvesByHours.get(hours) ?? [];
    list.push(chart.min, chart.max, chart.median);
    if (withRuns[i]) for (const run of chart.runs) list.push(run.values);
    curvesByHours.set(hours, list);
  });
  const indexesByHours = new Map(
    [...curvesByHours].map(([hours, list]) => [hours, sharedIndexes(list)])
  );
  return hoursOf.map((hours) =>
    hours === null ? [] : (indexesByHours.get(hours) ?? [])
  );
}

/**
 * Whether two charts are drawn at the same hours. A median copied into another
 * chart as a dashed line is the same line as in its own chart only then; at
 * other hours the two would be sampled at other points and could differ.
 */
export function sameHours(
  a: GroupCurves | null,
  b: GroupCurves | null
): boolean {
  return a !== null && b !== null && sameTimes(a.times, b.times);
}

/** 'shared': one axis height for every chart; 'own': each chart's own. */
export type Scale = 'shared' | 'own';

/** What one chart of the page draws. */
export type CurvePanel = {
  group: RunGroup;
  curves: GroupCurves | null;
  // The points of the curves that are drawn.
  drawnAt: number[];
  // The height of the chart's axis, in people.
  top: number;
  // The median of the reference setting, drawn dashed, with the points of its
  // own chart. null when there is none, or when it is on other hours.
  reference: { curves: GroupCurves; drawnAt: number[] } | null;
};

/**
 * What every chart of the page draws, and the hours the time axis reaches.
 */
export function buildPanels(
  groups: readonly RunGroup[],
  metric: Metric,
  scale: Scale
): { panels: CurvePanel[]; lengthHours: number } {
  const curves = groups.map((group) => buildGroupCurves(group, metric));
  const sharedTop = curveAxisTop(largestValue(curves));
  // Every chart has the time axis of the longest run that is drawn; a setting
  // that cannot be drawn does not stretch the axis of the others.
  const drawnHours = curves.map((c) => (c ? c.times[c.times.length - 1] : 0));
  const lengthHours = Math.max(0, ...drawnHours) || longestHours(groups);
  const drawnAt = drawnIndexes(curves, groups.map(showsRunLines));
  const panels = groups.map((group, i) => {
    // The dashed reference only makes sense where every chart has one scale.
    const reference = scale === 'shared' ? referenceGroup(groups, group) : null;
    const at = reference ? groups.indexOf(reference) : -1;
    const referenceCurves = at >= 0 ? curves[at] : null;
    return {
      group,
      curves: curves[i],
      drawnAt: drawnAt[i],
      top:
        scale === 'shared' ? sharedTop : curveAxisTop(largestValue([curves[i]])),
      // The reference is drawn at its own hours and with the points of its own
      // chart; referenceGroup has already required the same length of run, but
      // not that the two were plotted at the same hours.
      reference:
        curves[i] !== null &&
        referenceCurves !== null &&
        sameHours(curves[i], referenceCurves)
          ? { curves: referenceCurves, drawnAt: drawnAt[at] }
          : null
    };
  });
  return { panels, lengthHours };
}

function fmt(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** An SVG path through points: "M x y L x y ...". */
export function linePath(points: readonly (readonly [number, number])[]): string {
  const path = points
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${fmt(x)} ${fmt(y)}`)
    .join(' ');
  // A single point is a line of no length, so that a round cap draws it as a dot.
  return points.length === 1 ? `${path} L${fmt(points[0][0])} ${fmt(points[0][1])}` : path;
}

/** The path of a curve: its values at `indexes`, on the plot's scale. */
export function curvePath(
  times: readonly number[],
  values: readonly number[],
  indexes: readonly number[],
  lengthHours: number,
  top: number,
  plot: Plot = PLOT
): string {
  return linePath(
    indexes.map((i) => [xOf(times[i], lengthHours, plot), yOf(values[i], top, plot)])
  );
}

/**
 * The closed outline between a lower and an upper curve: along the lower curve
 * at `lowerIndexes`, back along the upper curve at `upperIndexes`.
 */
export function bandPath(
  times: readonly number[],
  lower: readonly number[],
  upper: readonly number[],
  lowerIndexes: readonly number[],
  upperIndexes: readonly number[],
  lengthHours: number,
  top: number,
  plot: Plot = PLOT
): string {
  if (lowerIndexes.length === 0 || upperIndexes.length === 0) return '';
  const forward = lowerIndexes.map(
    (i): [number, number] => [xOf(times[i], lengthHours, plot), yOf(lower[i], top, plot)]
  );
  const backward = [...upperIndexes]
    .reverse()
    .map((i): [number, number] => [xOf(times[i], lengthHours, plot), yOf(upper[i], top, plot)]);
  return `${linePath([...forward, ...backward])} Z`;
}

/** A count in few characters for an axis: 950, 1.2k, 17k, 2M. */
export function compactCount(value: number): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${trimZero(value / 1e6)}M`;
  if (abs >= 1e3) return `${trimZero(value / 1e3)}k`;
  return trimZero(value);
}

function trimZero(value: number): string {
  return String(Number(value.toFixed(1)));
}

/** The longest run on the page, so that every small chart has the same time axis. */
export function longestHours(groups: readonly RunGroup[]): number {
  let longest = 0;
  for (const group of groups) {
    if (group.lengthHours > longest) longest = group.lengthHours;
  }
  return longest;
}

/**
 * Whether a group's runs are drawn as lines: up to MAX_RUN_LINES of them, and
 * all of the runs whose settings are not recorded, which may not be of one
 * setting.
 */
export function showsRunLines(group: RunGroup): boolean {
  return group.steps === null || group.n <= MAX_RUN_LINES;
}

/**
 * Whether a group gets a band and a median: three or more runs of a known
 * setting.
 */
export function showsBand(group: RunGroup): boolean {
  return group.n >= 3 && group.steps !== null;
}

/** The axis maximum for the largest value, from the ladder the dot chart uses. */
export function curveAxisTop(largest: number): number {
  return axisMaxFor(largest);
}
