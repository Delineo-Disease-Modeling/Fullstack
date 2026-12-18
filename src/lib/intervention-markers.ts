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
// as "off", as in a run made before the control existed. Nothing is guessed for
// a row that cannot be read.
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
// One row that cannot be read leaves the whole schedule unknown: it may be the
// one the run started with, or the one that holds at an hour it shares.
function readSchedule(metadata: unknown): Step[] {
  if (!isRecord(metadata) || !Array.isArray(metadata.interventions)) {
    return [];
  }
  const rows: Row[] = [];
  // Array.from, so that a hole in the list is a row that cannot be read.
  for (const entry of Array.from(metadata.interventions)) {
    const row = readRow(entry);
    if (!row) return [];
    rows.push(row);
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
  if (level.kind === 'multiplier') {
    const times = formatNumber(value, 2);
    // 0.999 is not "×1", which would read as no limit.
    const collapsed = value !== 0 && (times === '0' || times === '1');
    return `${level.label} ×${collapsed ? String(value) : times}`;
  }
  // A part is never written as nobody or as everyone.
  const percent = formatNumber(value * 100, 1);
  if (value > 0 && percent === '0') return `${level.label} <0.1%`;
  if (value < 1 && percent === '100') return `${level.label} >99.9%`;
  return `${level.label} ${percent}%`;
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

// The last hour a series of a run reaches, or Infinity when it has no usable
// hour (then it does not say where the run ended).
export function lastHourOf(series: unknown): number {
  let last = Number.NEGATIVE_INFINITY;
  if (Array.isArray(series)) {
    for (const point of series) {
      const time = isRecord(point) ? point.time : undefined;
      if (typeof time === 'number' && Number.isFinite(time) && time > last) {
        last = time;
      }
    }
  }
  return last === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : last;
}

// What a chart keeps of a run's zone-wide answer: the interventions the run
// recorded and the last hour it reaches. null when the answer has no such
// field or does not say how long the run lasted: a change cannot be placed
// within a run whose end is not known, so nothing is drawn for it (see
// isStillProcessing and waitForRunEnd).
export function readRunInterventions(
  data: unknown
): { interventions: unknown; until: number } | null {
  if (!isRecord(data)) return null;
  const metadata = data.metadata;
  if (!isRecord(metadata) || !('interventions' in metadata)) return null;
  const until = lastHourOf(data.iot);
  if (until === Number.POSITIVE_INFINITY) return null;
  return { interventions: metadata.interventions, until };
}

// Whether an answer is that of a run which is still being processed: its
// metadata is there (the interventions are recorded) but not the series that
// say how long the run lasted. The chart route answers like that between the
// upload of a run and the end of its processing.
export function isStillProcessing(data: unknown): boolean {
  if (!isRecord(data)) return false;
  const metadata = data.metadata;
  return (
    isRecord(metadata) &&
    'interventions' in metadata &&
    lastHourOf(data.iot) === Number.POSITIVE_INFINITY
  );
}

// Asks for a run's zone-wide answer until it says where the run ended: after
// each answer of a run still being processed, `wait` resolves and it asks
// again, at most `maxTries` times. Returns the last answer, which is the one
// that carries the end of the run unless the tries ran out. An answer that is
// not that of a run being processed (no interventions recorded, or complete)
// ends it at once. A failure of `fetchAnswer` or `wait` is passed on.
export async function waitForRunEnd(
  fetchAnswer: () => Promise<unknown>,
  wait: () => Promise<void>,
  maxTries: number
): Promise<unknown> {
  for (let attempt = 1; ; attempt += 1) {
    const answer = await fetchAnswer();
    if (!isStillProcessing(answer) || attempt >= maxTries) return answer;
    await wait();
  }
}

// Asks for the runs whose end is not known yet, with at most one asker (a
// `waitForRunEnd`) per run, whoever wants it: a run that is already being
// asked for is not asked for twice, and an asker goes on when the chart's
// selection changes, as the answer does not depend on it.
// - `watch(id, answerSoFar)`: when the answer in hand is already that of a run
//   still being processed, it counts as the first ask, so the first request
//   comes after the wait and not at once.
// - A failed ask is asked again after the wait, until `maxFailures` in a row.
// - An asker is given up after `maxMs` in all, with its request cancelled,
//   whatever that request is doing (the client of the chart route asks again
//   by itself, for as long as it is told to wait).
// - `onEnd` gets the last answer of a run (the one that says where it ended,
//   or the last one when the tries ran out); `onError` the failure that ended
//   an asker, or its giving up. After either the run may be watched again.
// - `cancel`, `keepOnly` and `stop` cancel the askers of one run, of the runs
//   that are not wanted any more, or of all; neither callback is called for
//   them, and what they still receive is dropped.
export type RunWatcher = {
  watch: (id: number, answerSoFar?: unknown) => void;
  cancel: (id: number) => void;
  keepOnly: (ids: readonly number[]) => void;
  stop: () => void;
};

export function createRunWatcher(options: {
  fetchAnswer: (id: number, signal: AbortSignal) => Promise<unknown>;
  wait: (signal: AbortSignal) => Promise<void>;
  maxTries: number;
  maxFailures: number;
  maxMs: number;
  onEnd: (id: number, answer: unknown) => void;
  onError: (id: number, error: unknown) => void;
}): RunWatcher {
  const { fetchAnswer, wait, maxTries, maxFailures, maxMs, onEnd, onError } =
    options;
  type Asker = {
    controller: AbortController;
    deadline: ReturnType<typeof setTimeout>;
  };
  const askers = new Map<number, Asker>();

  const cancel = (id: number) => {
    const asker = askers.get(id);
    if (asker === undefined) return;
    askers.delete(id);
    clearTimeout(asker.deadline);
    asker.controller.abort();
  };

  return {
    watch(id, answerSoFar) {
      if (askers.has(id)) return;
      const controller = new AbortController();
      const { signal } = controller;
      const asker: Asker = {
        controller,
        deadline: setTimeout(() => {
          if (askers.get(id) !== asker) return;
          askers.delete(id);
          controller.abort();
          onError(
            id,
            new Error(`Gave up asking for run ${id} after ${maxMs} ms`)
          );
        }, maxMs)
      };
      askers.set(id, asker);

      let known = answerSoFar;
      let failures = 0;
      const ask = async (): Promise<unknown> => {
        if (known !== undefined) {
          const answer = known;
          known = undefined;
          return answer;
        }
        for (;;) {
          try {
            const answer = await fetchAnswer(id, signal);
            failures = 0;
            return answer;
          } catch (error) {
            failures += 1;
            if (signal.aborted || failures >= maxFailures) throw error;
            await wait(signal);
          }
        }
      };

      waitForRunEnd(ask, () => wait(signal), maxTries).then(
        (answer) => {
          if (askers.get(id) !== asker) return;
          askers.delete(id);
          clearTimeout(asker.deadline);
          onEnd(id, answer);
        },
        (error) => {
          if (askers.get(id) !== asker) return;
          askers.delete(id);
          clearTimeout(asker.deadline);
          onError(id, error);
        }
      );
    },
    cancel,
    keepOnly(ids) {
      for (const id of [...askers.keys()]) {
        if (!ids.includes(id)) cancel(id);
      }
    },
    stop() {
      for (const id of [...askers.keys()]) cancel(id);
    }
  };
}

// Where the policies of a run change, within the hours a chart actually plots.
// `times` are the x values of the plotted series. `until` is the last hour of
// the run itself, for a chart whose hours reach further (a longer run drawn
// over this one). A row that changes nothing compared with the row before it
// makes no marker, and neither does a change that starts after the last plotted
// hour or after the run ended. A run that had ended before the chart starts has
// no marker at all: nothing of it is in the chart. Anything unreadable gives no
// markers, never an error.
export function interventionMarkers(
  metadata: unknown,
  times: readonly number[],
  until: number = Number.POSITIVE_INFINITY
): InterventionMarker[] {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (typeof time === 'number' && Number.isFinite(time)) {
      if (time < first) first = time;
      if (time > last) last = time;
    }
  }
  if (first > last || first > until) return [];

  const gap = (last - first) * LABEL_GAP_SHARE;
  const middle = (first + last) / 2;
  const markers: InterventionMarker[] = [];
  let before: Levels = OFF;

  for (const step of readSchedule(metadata)) {
    const changes = LEVELS.filter(
      (level) => step.levels[level.key] !== before[level.key]
    ).map((level) => describe(level, step.levels[level.key]));
    before = step.levels;
    if (changes.length === 0 || step.time > last || step.time > until) {
      continue;
    }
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
