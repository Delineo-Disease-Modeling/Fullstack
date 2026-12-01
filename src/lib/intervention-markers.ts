// "Intervention markers": where on the time axis of an outcome chart a run's
// policies start or change. A run records its policies in
// `metadata.interventions`, a list of rows with the hour each row starts and
// the five levels (mask, vaccine, selfiso, lockdown, capacity). The simulator
// sorts the rows by time and, for a given step, uses the last row that has
// started; a step before the first row still uses the first row of the sorted
// list (Simulation/simulator/world.py get_interventions). So when several rows
// share the earliest hour, the first of them applies until that hour and the
// last of them from it on. This module reads the same rows and says where
// something changes. Pure functions only, so they can be tested without a
// browser. No React and no store.
//
// The chart's x values are the hour that ENDS at that number: the step with key
// 60 * h minutes is plotted at h. The simulator applies a row whose time is T
// from the step with key 60 * T, so the first plotted point that can differ is
// the one at x = T, and that is where the line is drawn. (Checked on 100
// same-seed run pairs: the paired curves never differed before x = T, and the
// earliest difference was at x = T.)

type Level = {
  key: 'mask' | 'vaccine' | 'selfiso' | 'lockdown' | 'capacity';
  label: string;
  // A share is between 0 and 1 and shown as a percentage. The capacity level
  // is a multiplier of each place's own capacity, so it is not capped at 1.
  kind: 'share' | 'multiplier';
  // The level that means "no intervention".
  off: number;
};

const LEVELS: readonly Level[] = [
  { key: 'mask', label: 'Mask', kind: 'share', off: 0 },
  { key: 'vaccine', label: 'Vaccine', kind: 'share', off: 0 },
  { key: 'selfiso', label: 'Self-isolation', kind: 'share', off: 0 },
  { key: 'lockdown', label: 'Lockdown', kind: 'share', off: 0 },
  { key: 'capacity', label: 'Capacity', kind: 'multiplier', off: 1 }
];

type Levels = Record<Level['key'], number>;

// Every level at "no intervention": what a run has before its first row says
// anything, and what a missing level in a row means.
const OFF: Levels = {
  mask: 0,
  vaccine: 0,
  selfiso: 0,
  lockdown: 0,
  capacity: 1
};

type Row = { time: number; levels: Levels };

export type InterventionMarker = {
  // The hour the change takes effect, as the run recorded it. The first row of
  // a run always applies from the start, so its marker says 0.
  time: number;
  // Where the line is drawn: `time`, but never before the first plotted hour.
  at: number;
  // The side of its line on which the number is drawn: to the right, except in
  // the right half of the chart, where it is drawn to the left so that it
  // stays inside the plot.
  side: 'left' | 'right';
  // The row, counted from the top of the chart, on which the line's number is
  // drawn. Numbers that could touch take different rows. When the first
  // MAX_ROWS rows are all taken by numbers close to this one, or this is
  // beyond the MAX_NUMBERED-th line, the line gets no number (null).
  row: number | null;
  // What changed, for example "Mask 50%, Vaccine 65%".
  text: string;
};

// Rows of numbers that fit in the shortest chart (280 px): 8 rows of 13 px.
export const MAX_ROWS = 8;
// The spacing below allows for numbers of two digits, so lines after the 99th
// carry no number on the chart.
export const MAX_NUMBERED = 99;
// Two numbers drawn on the same side of lines closer than this share of the
// plotted hours can touch: 6% is about 13 px on the narrowest plot the page
// draws (about 220 px, one column on a 375 px phone; two columns on a 769 px
// window give 252 px), and a number is 7 px wide (13 px with two digits).
const LABEL_GAP_SHARE = 0.06;
// Numbers drawn facing each other (the earlier one to the right of its line, the
// later one to the left of its own) also need the room both of them take and
// the space each keeps from its line (5 px): about 36 px with two digits each,
// which is three times the above.
const FACING_GAP_FACTOR = 3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// One row, or null when it cannot be trusted: a time that is not a finite
// number of hours >= 0, a level that is present but not a finite number, a
// share outside 0..1, or a negative multiplier. A level that is absent counts
// as "off", as in a run made before the control existed. A row that cannot be
// read is left out; nothing is guessed for it.
function readRow(value: unknown): Row | null {
  if (!isRecord(value)) return null;
  const time = value.time;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) {
    return null;
  }
  const levels: Levels = { ...OFF };
  for (const level of LEVELS) {
    const raw = value[level.key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
      return null;
    }
    if (level.kind === 'share' && raw > 1) return null;
    levels[level.key] = raw;
  }
  return { time, levels };
}

type Step = { time: number; levels: Levels };

// The schedule as the simulator applies it: the levels in force from hour 0,
// then the levels from each hour at which a row starts. Rows are sorted by time
// (a stable sort, as in the simulator). When several rows start at the same
// hour, the last one listed applies from that hour on, as the simulator's
// bisect finds it. Before the earliest hour the simulator uses the first row of
// the sorted list, so the first row applies from hour 0 whatever time it
// carries, and if it shares its hour with other rows it holds only until then.
function readSchedule(metadata: unknown): Step[] {
  if (!isRecord(metadata) || !Array.isArray(metadata.interventions)) {
    return [];
  }
  const rows: Row[] = [];
  for (const entry of metadata.interventions) {
    const row = readRow(entry);
    if (row) rows.push(row);
  }
  rows.sort((a, b) => a.time - b.time);

  const groups: Row[][] = [];
  for (const row of rows) {
    const group = groups[groups.length - 1];
    if (group && group[0].time === row.time) {
      group.push(row);
    } else {
      groups.push([row]);
    }
  }
  if (groups.length === 0) return [];

  const lastOf = (group: Row[]): Row => group[group.length - 1];
  const [earliest, ...later] = groups;
  const steps: Step[] = [];
  if (earliest[0].time > 0) {
    steps.push({ time: 0, levels: earliest[0].levels });
    steps.push({ time: earliest[0].time, levels: lastOf(earliest).levels });
  } else {
    // A row at hour 0 is in force from the first step, so the last one wins.
    steps.push({ time: 0, levels: lastOf(earliest).levels });
  }
  for (const group of later) {
    steps.push({ time: group[0].time, levels: lastOf(group).levels });
  }
  return steps;
}

function formatNumber(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

function describe(level: Level, value: number): string {
  if (value === level.off) {
    return `${level.label} off`;
  }
  return level.kind === 'share'
    ? `${level.label} ${formatNumber(value * 100, 1)}%`
    : `${level.label} ×${formatNumber(value, 2)}`;
}

// The first row that no earlier marker whose number could touch this one is
// using, or null when the first MAX_ROWS rows are all in use. The markers come
// in time order, so only earlier ones can be close. A marker without a number
// takes no row.
function freeRow(
  placed: readonly InterventionMarker[],
  at: number,
  side: InterventionMarker['side'],
  gap: number
): number | null {
  const taken = new Set<number>();
  for (const marker of placed) {
    if (marker.row === null) continue;
    const reach = marker.side === side ? gap : gap * FACING_GAP_FACTOR;
    if (Math.abs(at - marker.at) <= reach) taken.add(marker.row);
  }
  for (let row = 0; row < MAX_ROWS; row++) {
    if (!taken.has(row)) return row;
  }
  return null;
}

// Where the policies of a run change, within the hours a chart actually plots.
// `times` are the x values of the plotted series. A row that changes nothing
// compared with the row before it makes no marker, and neither does a change
// that starts after the last plotted hour. Anything unreadable gives no
// markers, never an error.
export function interventionMarkers(
  metadata: unknown,
  times: readonly number[]
): InterventionMarker[] {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (typeof time === 'number' && Number.isFinite(time)) {
      if (time < first) first = time;
      if (time > last) last = time;
    }
  }
  if (first > last) return [];

  const gap = (last - first) * LABEL_GAP_SHARE;
  const middle = (first + last) / 2;
  const markers: InterventionMarker[] = [];
  let before: Levels = OFF;

  for (const step of readSchedule(metadata)) {
    const changes = LEVELS.filter(
      (level) => step.levels[level.key] !== before[level.key]
    ).map((level) => describe(level, step.levels[level.key]));
    before = step.levels;
    if (changes.length === 0 || step.time > last) continue;
    const at = Math.max(step.time, first);
    const side = at > middle ? 'left' : 'right';
    markers.push({
      time: step.time,
      at,
      side,
      row:
        markers.length < MAX_NUMBERED ? freeRow(markers, at, side, gap) : null,
      text: changes.join(', ')
    });
  }
  return markers;
}
