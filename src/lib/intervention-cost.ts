// Pure logic behind "What the interventions cost": next to how many infections
// an intervention run has fewer than its baseline, say how many hours people
// were kept away from places by lockdown and by self-isolation. The engine
// counts these as person-timesteps (membership.py: one count per person who was
// due at a place in a time step and was kept at home instead). Its time step is
// one hour, so a count reads as person-hours. No React, no network and no
// store, so it is unit-testable via node:test.

// One person kept at home for one hour when they were due at a place.
export const PERSON_HOUR_EXPLANATION =
  'One person-hour is one person kept at home for one hour when they were due at a place.';

// What the numbers do and do not cover, shown under them.
export const COST_SCOPE_NOTE =
  'Counts only lockdown and self-isolation. Masks and vaccines keep no one home, so they show nothing here. This compares one run of each scenario: the difference in new infections can change with the random seed.';

export type MovementRedirects = {
  lockdown: number;
  selfIsolation: number;
};

export type InterventionCost = {
  lockdownHours: number;
  selfIsolationHours: number;
  // People in the zone, from the same chart data as the infection counts.
  residents: number;
  baselineNew: number;
  interventionNew: number;
  // baselineNew - interventionNew: negative when the intervention run has more.
  averted: number;
};

export type CostFailure =
  | 'no-movement-interventions'
  | 'unclear-time-step'
  | 'no-outcome-data'
  | 'different-populations'
  | 'different-lengths'
  | 'impossible-movement-counts';

export type CostResult =
  | { ok: true; cost: InterventionCost }
  | { ok: false; reason: CostFailure };

// What one run's chart data says about its outcome.
export type RunOutcome = {
  // People in the zone: Susceptible at the first point plus the disease total
  // at the first point, the same sum computeOutcomeStats starts from.
  population: number;
  // The same number as computeOutcomeStats(...).newInfections (a test pins
  // this), but only when the inputs are complete and consistent.
  newInfections: number;
  // The hour of every point of the run's whole-run series.
  times: number[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A count the engine could really have produced: a whole, non-negative number.
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * The engine's count of person-timesteps kept at home by lockdown and by
 * self-isolation, from a run's metadata. Null when the run has no such field
 * (a run without lockdown or self-isolation, or from an engine that did not
 * record it) or when either count is not a whole non-negative number. The
 * capacity count is ignored: that control is disabled.
 */
export function readMovementRedirects(
  metadata: unknown
): MovementRedirects | null {
  if (!isRecord(metadata)) {
    return null;
  }
  const raw = metadata.movement_intervention_redirects;
  if (!isRecord(raw)) {
    return null;
  }
  if (!isCount(raw.lockdown) || !isCount(raw.selfiso)) {
    return null;
  }
  return { lockdown: raw.lockdown, selfIsolation: raw.selfiso };
}

/**
 * True when the points of a whole-run series (times in hours) are one hour
 * apart, which is how an engine time step of one hour shows up. A missing
 * point (a gap of 2) does not change the step, but a gap of half an hour or of
 * two hours everywhere does, and then the counts are not person-hours.
 */
export function stepsAreOneHour(times: readonly unknown[]): boolean {
  if (times.length < 2) {
    return false;
  }
  let smallest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < times.length; i += 1) {
    const time = times[i];
    if (typeof time !== 'number' || !Number.isFinite(time)) {
      return false;
    }
    if (i === 0) {
      continue;
    }
    const gap = time - (times[i - 1] as number);
    // Every gap must be a whole, positive number of hours.
    if (!(gap > 0) || Math.abs(gap - Math.round(gap)) > 1e-9) {
      return false;
    }
    smallest = Math.min(smallest, gap);
  }
  return Math.abs(smallest - 1) < 1e-9;
}

function isRecordPoint(point: unknown): point is Record<string, unknown> {
  return typeof point === 'object' && point !== null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * How many people were infected at the start, read the way the existing
 * comparison card reads it (a list of ids wins over a count), but never
 * guessed: null when the metadata gives neither a list of ids nor a whole
 * non-negative count, because a missing seed count would make the initial
 * infected look like new infections. Blank ids do not count, and the same id
 * twice is not two people, so a list with a repeated id is refused.
 */
export function readSeededCount(metadata: unknown): number | null {
  if (!isRecord(metadata)) {
    return null;
  }
  const ids = metadata.initial_infected_ids;
  if (Array.isArray(ids)) {
    const seen = new Set<string>();
    for (const id of Array.from(ids)) {
      if (typeof id !== 'string' && typeof id !== 'number') {
        return null;
      }
      const name = String(id).trim();
      if (name === '') {
        continue;
      }
      if (seen.has(name)) {
        return null;
      }
      seen.add(name);
    }
    return seen.size;
  }
  const count = metadata.initial_infected_count;
  return isCount(count) ? count : null;
}

// The disease total of one point of `iot` (every key but the hour and
// "All People", as diseaseTotalAtPoint reads it), but only when each of those
// values is a whole non-negative number: a value that is a string, fractional
// or negative would be dropped or cancelled out by the permissive helper.
function strictDiseaseTotal(point: Record<string, unknown>): number | null {
  let total = 0;
  for (const [key, value] of Object.entries(point)) {
    if (key === 'time' || key === 'All People') {
      continue;
    }
    if (!isCount(value)) {
      return null;
    }
    total += value;
  }
  return isCount(total) ? total : null;
}

/**
 * True for the chart data of a run whose statistics have not been stored yet:
 * the upload route first stores only the run's metadata, and the two whole-run
 * series arrive when processing has finished. Such a chart has neither series
 * (or has both empty); asking again a little later gives the real one. A chart
 * with one series and not the other is cut short, not unfinished.
 */
export function looksUnfinished(chart: unknown): boolean {
  if (!isRecord(chart)) {
    return false;
  }
  const empty = (series: unknown) =>
    series === undefined || (Array.isArray(series) && series.length === 0);
  return empty(chart.iot) && empty(chart.states);
}

/**
 * The outcome of one run from its chart data, or null when the data cannot
 * say it. computeOutcomeStats fills in zeros for what is missing and clamps
 * what is impossible, so a truncated or contradictory chart comes out as "0 new
 * infections"; next to a real number that is a wrong comparison. So the chart
 * is checked first: the two whole-run series must be complete, of the same
 * length and at the same hours, in order; every count must be a whole number;
 * the cumulative disease total must never fall; and Susceptible must be what
 * the code that builds these series makes it at every hour: the number of
 * people minus the disease total, but not below zero (sim-processor.ts). With
 * several variants the disease total can add up to more than the people, which
 * is why it is clamped at zero and not an equality. The initial infected must
 * be stated, be distinct people and fit in the first count. A real zero
 * (everyone still susceptible at the end) is kept.
 */
export function readRunOutcome(chart: unknown): RunOutcome | null {
  if (!isRecord(chart)) {
    return null;
  }
  const { iot, states } = chart;
  if (!Array.isArray(iot) || !Array.isArray(states)) {
    return null;
  }
  if (iot.length === 0 || iot.length !== states.length) {
    return null;
  }
  // Array.from visits holes as undefined, so a sparse array is refused too.
  const iotPoints: unknown[] = Array.from(iot);
  const statePoints: unknown[] = Array.from(states);
  if (!iotPoints.every(isRecordPoint) || !statePoints.every(isRecordPoint)) {
    return null;
  }
  const times: number[] = [];
  let population = 0;
  let previousDisease = 0;
  let lastSusceptible = 0;
  let firstDisease = 0;
  for (let i = 0; i < iotPoints.length; i += 1) {
    const point = iotPoints[i] as Record<string, unknown>;
    const state = statePoints[i] as Record<string, unknown>;
    const time = point.time;
    // Hours count from the start of the run: hour 0 (older runs) or 1, never before.
    if (!finite(time) || time < 0 || time !== state.time) {
      return null;
    }
    if (i > 0 && !(time > times[i - 1])) {
      return null;
    }
    times.push(time);
    const disease = strictDiseaseTotal(point);
    const susceptible = state.Susceptible;
    if (disease === null || !isCount(susceptible)) {
      return null;
    }
    if (i === 0) {
      // Everybody is susceptible or in the disease total at the first hour.
      firstDisease = disease;
      population = susceptible + disease;
      if (!isCount(population) || population === 0) {
        return null;
      }
    }
    // cumulative: nobody leaves the disease total
    if (disease < previousDisease) {
      return null;
    }
    if (susceptible !== Math.max(0, population - disease)) {
      return null;
    }
    previousDisease = disease;
    lastSusceptible = susceptible;
  }
  const seeded = readSeededCount(chart.metadata);
  if (seeded === null || seeded > firstDisease) {
    return null;
  }
  return {
    population,
    newInfections: population - lastSusceptible - seeded,
    times
  };
}

function sameTimes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((time, i) => time === b[i]);
}

/**
 * Put the cost of an intervention run next to its infections averted, from the
 * chart data (`/chartdata`) of the INTERVENTION run and of its BASELINE. The
 * counts of kept-home hours are read from the intervention run, and the hours
 * of its series must be one hour apart. The two runs must be over the same
 * number of people and the same hours, or they are not a comparison. The chart
 * data does not say which zone a run belongs to, so two different zones with
 * the same population and length cannot be told apart here. Lockdown and
 * self-isolation exclude each other within a person-hour, so together they
 * cannot exceed the number of people times the hours the run spans (a missing
 * sample does not shorten the run).
 */
export function buildInterventionCost(input: {
  intervention: unknown;
  baseline: unknown;
}): CostResult {
  const { intervention, baseline } = input;
  const redirects = readMovementRedirects(
    isRecord(intervention) ? intervention.metadata : undefined
  );
  if (redirects === null) {
    return { ok: false, reason: 'no-movement-interventions' };
  }
  const interventionOutcome = readRunOutcome(intervention);
  const baselineOutcome = readRunOutcome(baseline);
  if (interventionOutcome === null || baselineOutcome === null) {
    // A series that is not usable is not one whose step can be read either:
    // say what is wrong with the data, not the unit, in this case.
    return { ok: false, reason: 'no-outcome-data' };
  }
  if (!stepsAreOneHour(interventionOutcome.times)) {
    return { ok: false, reason: 'unclear-time-step' };
  }
  if (interventionOutcome.population !== baselineOutcome.population) {
    return { ok: false, reason: 'different-populations' };
  }
  if (!sameTimes(interventionOutcome.times, baselineOutcome.times)) {
    return { ok: false, reason: 'different-lengths' };
  }
  const { times } = interventionOutcome;
  const hoursOfTheRun = times[times.length - 1] - times[0] + 1;
  const kept = redirects.lockdown + redirects.selfIsolation;
  if (kept > interventionOutcome.population * hoursOfTheRun) {
    return { ok: false, reason: 'impossible-movement-counts' };
  }
  return {
    ok: true,
    cost: {
      lockdownHours: redirects.lockdown,
      selfIsolationHours: redirects.selfIsolation,
      residents: interventionOutcome.population,
      baselineNew: baselineOutcome.newInfections,
      interventionNew: interventionOutcome.newInfections,
      averted: baselineOutcome.newInfections - interventionOutcome.newInfections
    }
  };
}

// 17304 -> "17,304". Always the same grouping, whatever the browser's locale,
// so the text reads the same everywhere.
export function formatCount(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** "17,304 person-hours", "1 person-hour". */
export function formatPersonHours(hours: number): string {
  return `${formatCount(hours)} ${Math.round(hours) === 1 ? 'person-hour' : 'person-hours'}`;
}

/**
 * "9" for 17,304 person-hours among 1,928 residents; one decimal below 10
 * hours, none from 10 up. Null when the number of residents is not known.
 */
export function formatHoursPerResident(
  hours: number,
  residents: number | null
): string | null {
  if (residents === null || !(residents > 0) || !Number.isFinite(hours)) {
    return null;
  }
  const each = hours / residents;
  if (each > 0 && each < 0.05) {
    return 'less than 0.1';
  }
  if (each >= 10) {
    return Math.round(each).toLocaleString('en-US');
  }
  return String(Number(each.toFixed(1)));
}

/** "about 9 hours per resident"; null when it cannot be said. */
export function describeHoursPerResident(
  hours: number,
  residents: number | null
): string | null {
  // Nobody was kept home: "about 0 hours per resident" would only repeat it.
  if (!(hours > 0)) {
    return null;
  }
  const each = formatHoursPerResident(hours, residents);
  if (each === null) {
    return null;
  }
  // "less than 0.1" already says it is approximate.
  if (each.startsWith('less than')) {
    return `${each} hours per resident`;
  }
  return `about ${each} ${each === '1' ? 'hour' : 'hours'} per resident`;
}

/** "180 fewer", "5 more" or "no difference" than the baseline. */
export function describeAverted(averted: number): string {
  if (!Number.isFinite(averted)) {
    return '—';
  }
  const count = Math.round(Math.abs(averted));
  if (count === 0) {
    return 'no difference';
  }
  return `${formatCount(count)} ${averted > 0 ? 'fewer' : 'more'}`;
}
