import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  MAX_EXPLICIT_RUNS,
  assignLanes,
  axisMaxFor,
  axisPosition,
  axisTicks,
  commonFacts,
  DOT_SPACING_PX,
  formatDuration,
  formatMedian,
  formatPeopleSimulated,
  groupKey,
  groupRuns,
  isPeakPending,
  minLaneGap,
  outcomeOf,
  parseScenarioTarget,
  readModel,
  readScheduleKey,
  readSteps,
  rowTitle,
  rowTitles,
  settingsLabel,
  summarizeRun,
  targetKey,
  variesAcross
} = await import('./scenario-runs.ts');

const NEUTRAL = {
  time: 0,
  mask: 0,
  vaccine: 0,
  selfiso: 0,
  lockdown: 0,
  capacity: 1
};

// A chart the way /chartdata returns it: the cumulative disease total per hour
// (iot), and Susceptible = people - total (states), which readRunOutcome checks.
function chart({
  population,
  totals,
  recovered,
  seeded = 1,
  interventions = [NEUTRAL],
  metadata = {}
}) {
  return {
    iot: totals.map((total, i) => ({ time: i + 1, Delta: total })),
    states: totals.map((total, i) => ({
      time: i + 1,
      Susceptible: Math.max(0, population - total),
      Recovered: recovered ? recovered[i] : 0,
      Removed: 0
    })),
    ages: [],
    sexes: [],
    metadata: {
      initial_infected_count: seeded,
      interventions,
      ...metadata
    }
  };
}

const saved = (simId) => ({ simId, name: 'Untitled Run', createdAt: null });

// 72 hours: 1 infected at the start, growing by `step` each hour from hour 2.
function growing(step, hours = 72) {
  return Array.from({ length: hours }, (_, i) => 1 + step * i);
}

// ------------------------------------------------------------ web address

test('an address with neither zone nor runs names nothing', () => {
  assert.deepEqual(parseScenarioTarget(null, null), { kind: 'none' });
  assert.deepEqual(parseScenarioTarget(undefined, undefined), { kind: 'none' });
  assert.deepEqual(parseScenarioTarget('', '  '), { kind: 'none' });
});

test('a zone number names a zone', () => {
  assert.deepEqual(parseScenarioTarget('70', null), { kind: 'zone', zoneId: 70 });
  assert.deepEqual(parseScenarioTarget(' 7 ', ''), { kind: 'zone', zoneId: 7 });
});

test('run numbers are read in order, once each', () => {
  assert.deepEqual(parseScenarioTarget(null, '5,3,5, 9'), {
    kind: 'runs',
    simIds: [5, 3, 9]
  });
});

test('runs wins when both are given', () => {
  assert.deepEqual(parseScenarioTarget('70', '1,2'), {
    kind: 'runs',
    simIds: [1, 2]
  });
});

test('anything that is not a whole positive number is refused, not guessed', () => {
  for (const bad of ['abc', '0', '-1', '1.5', '1e3', '1,,2', '1,x', '٣']) {
    assert.equal(parseScenarioTarget(null, bad).kind, 'invalid', `runs=${bad}`);
  }
  for (const bad of ['abc', '0', '-3', '2.5', '1e2']) {
    assert.equal(parseScenarioTarget(bad, null).kind, 'invalid', `zone=${bad}`);
  }
});

test('too many run numbers are refused rather than cut off', () => {
  const many = Array.from({ length: MAX_EXPLICIT_RUNS + 1 }, (_, i) => i + 1);
  assert.equal(parseScenarioTarget(null, many.join(',')).kind, 'invalid');
  const exact = many.slice(0, MAX_EXPLICIT_RUNS);
  assert.equal(parseScenarioTarget(null, exact.join(',')).kind, 'runs');
});

test('the target key changes with the target', () => {
  const keys = [
    targetKey({ kind: 'none' }),
    targetKey({ kind: 'zone', zoneId: 7 }),
    targetKey({ kind: 'zone', zoneId: 8 }),
    targetKey({ kind: 'runs', simIds: [7] }),
    targetKey({ kind: 'runs', simIds: [7, 8] }),
    targetKey({ kind: 'invalid', message: 'x' })
  ];
  assert.equal(new Set(keys).size, keys.length);
});

// ----------------------------------------------------------------- settings

test('a run with only the neutral row has no intervention', () => {
  assert.deepEqual(readSteps({ interventions: [NEUTRAL] }, [1, 2, 72]), []);
});

test('a change of settings is read with its hour and words', () => {
  const steps = readSteps(
    {
      interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask: 0.4, selfiso: 0.4 }]
    },
    Array.from({ length: 72 }, (_, i) => i + 1)
  );
  assert.deepEqual(steps, [{ time: 12, text: 'Mask 40%, Self-isolation 40%' }]);
});

test('a run that does not say its settings is not "no intervention"', () => {
  assert.equal(readSteps(null, [1, 2]), null);
  assert.equal(readSteps({}, [1, 2]), null);
  assert.equal(readSteps({ interventions: 'none' }, [1, 2]), null);
  assert.equal(readSteps({ interventions: [] }, [1, 2]), null);
});

test('one row that cannot be read makes the whole list untrusted', () => {
  const bad = [
    { ...NEUTRAL, time: -1 },
    { ...NEUTRAL, time: '12' },
    { ...NEUTRAL, mask: 1.5 },
    { ...NEUTRAL, lockdown: -0.1 },
    { ...NEUTRAL, selfiso: 'high' },
    { ...NEUTRAL, capacity: -1 },
    null,
    7
  ];
  for (const row of bad) {
    assert.equal(
      readSteps({ interventions: [NEUTRAL, row] }, [1, 2, 72]),
      null,
      JSON.stringify(row)
    );
  }
});

test('a capacity above 1 is a multiplier and is allowed', () => {
  const steps = readSteps(
    { interventions: [NEUTRAL, { ...NEUTRAL, time: 2, capacity: 1.5 }] },
    [1, 2, 3]
  );
  assert.equal(steps?.length, 1);
});

test('settings are put in words', () => {
  assert.equal(settingsLabel(null), 'Interventions not recorded');
  assert.equal(settingsLabel([]), 'No intervention');
  assert.equal(
    settingsLabel([{ time: 12, text: 'Mask 40%' }]),
    'From hour 12: Mask 40%'
  );
  assert.equal(
    settingsLabel([{ time: 0, text: 'Mask 50%' }]),
    'From the start: Mask 50%'
  );
  assert.equal(
    settingsLabel([
      { time: 24, text: 'Lockdown 50%' },
      { time: 96, text: 'Lockdown off' }
    ]),
    'From hour 24: Lockdown 50%; then From hour 96: Lockdown off'
  );
  assert.equal(
    settingsLabel([{ time: 12.25, text: 'Mask 40%' }]),
    'From hour 12.3: Mask 40%'
  );
});

// ------------------------------------------------------------------ outcome

test('"few" is fewer than 1% of the people simulated, as in the hotspot panel', () => {
  assert.equal(outcomeOf(0, 10000), 'none');
  assert.equal(outcomeOf(1, 10000), 'few');
  assert.equal(outcomeOf(99, 10000), 'few');
  assert.equal(outcomeOf(100, 10000), 'spread');
  assert.equal(outcomeOf(5000, 10000), 'spread');
});

// ------------------------------------------------------------ one run's data

test('a run that spread is read with its numbers', () => {
  const totals = growing(5); // 1, 6, 11 ... 356 over 72 hours
  const result = summarizeRun(saved(11), chart({ population: 1000, totals }));
  assert.equal(result.ok, true);
  const run = result.summary;
  assert.equal(run.simId, 11);
  assert.equal(run.population, 1000);
  assert.equal(run.seeded, 1);
  assert.equal(run.lengthHours, 72);
  assert.equal(run.newInfections, 355);
  assert.equal(run.outcome, 'spread');
  assert.deepEqual(run.steps, []);
});

test('still growing in the last day means the peak was not reached', () => {
  const result = summarizeRun(
    saved(1),
    chart({ population: 1000, totals: growing(5) })
  );
  assert.equal(result.summary.peakNotReached, true);
  assert.equal(result.summary.peakHour, 72);
  assert.equal(result.summary.peakInfected, 356);
});

test('a curve that has come down again has a peak', () => {
  // Infected people grow by 5 an hour to hour 41, then nobody new; everyone
  // recovers 10 hours after being infected, so the active count peaks and falls.
  const totals = growing(5).map((t, i) => (i > 40 ? growing(5)[40] : t));
  const recovered = totals.map((_, i) => (i >= 10 ? totals[i - 10] : 0));
  const result = summarizeRun(
    saved(1),
    chart({ population: 1000, totals, recovered })
  );
  assert.equal(result.ok, true);
  assert.equal(result.summary.peakNotReached, false);
  assert.ok(result.summary.peakHour < 72 - 24);
});

test('a run where nobody else was infected has no new infections', () => {
  const totals = Array.from({ length: 72 }, () => 1);
  const recovered = totals.map((_, i) => (i >= 30 ? 1 : 0));
  const result = summarizeRun(
    saved(2),
    chart({ population: 1000, totals, recovered })
  );
  assert.equal(result.summary.newInfections, 0);
  assert.equal(result.summary.outcome, 'none');
  assert.equal(result.summary.peakNotReached, false);
});

test('a handful of new infections is "few"', () => {
  const totals = Array.from({ length: 72 }, (_, i) => (i < 10 ? 1 : 4));
  const result = summarizeRun(
    saved(3),
    chart({ population: 10000, totals, recovered: totals.map(() => 0) })
  );
  assert.equal(result.summary.newInfections, 3);
  assert.equal(result.summary.outcome, 'few');
});

test('a peak in the last day that is followed by a fall is a peak', () => {
  // Active infections rise by one an hour to hour `peak`, then fall by one an hour.
  const rising = (peak) => {
    const totals = Array.from({ length: 72 }, (_, i) => Math.min(i + 1, peak));
    const recovered = Array.from({ length: 72 }, (_, i) =>
      i + 1 > peak ? Math.min(i + 1 - peak, peak) : 0
    );
    return chart({ population: 1000, totals, recovered });
  };
  for (const peak of [30, 48, 49, 60]) {
    const run = summarizeRun(saved(30), rising(peak)).summary;
    assert.equal(run.peakHour, peak);
    assert.equal(run.peakNotReached, false, `peak at hour ${peak}`);
  }
});

test('isPeakPending: still growing at the end, a plateau, a fall, a short run', () => {
  const hours = (n) => Array.from({ length: n }, (_, i) => i + 1);
  // Growing to the last hour.
  assert.equal(isPeakPending(hours(72), hours(72)), true);
  // The same level for the last day (not more than a day before): not growing.
  const flat = hours(72).map((h) => Math.min(h, 40));
  assert.equal(isPeakPending(hours(72), flat), false);
  // One more than a day before, at the end: still growing.
  const slow = hours(72).map((h) => (h <= 48 ? 40 : 40 + (h - 48) / 24));
  assert.equal(isPeakPending(hours(72), slow), true);
  // Peak in the last day, then a fall to below the level of a day before.
  const fell = hours(72).map((h) => (h <= 60 ? h : 60 - (h - 60) * 4));
  assert.equal(isPeakPending(hours(72), fell), false);
  // Peak a day and a bit before the end.
  const early = hours(72).map((h) => (h <= 47 ? h : 94 - h));
  assert.equal(isPeakPending(hours(72), early), false);
  // A run shorter than a day is compared with its first hour.
  assert.equal(isPeakPending(hours(10), hours(10)), true);
  assert.equal(isPeakPending(hours(10), hours(10).map((h) => 11 - h)), false);
  // Nobody infected, or mismatched series: nothing to miss.
  assert.equal(isPeakPending(hours(72), hours(72).map(() => 0)), false);
  assert.equal(isPeakPending([], []), false);
  assert.equal(isPeakPending(hours(5), hours(4)), false);
});

test('a run with nobody infected at all has no peak to miss', () => {
  const result = summarizeRun(
    saved(32),
    chart({ population: 100, totals: Array.from({ length: 10 }, () => 0), seeded: 0 })
  );
  assert.equal(result.ok, true);
  assert.equal(result.summary.peakInfected, 0);
  assert.equal(result.summary.peakNotReached, false);
  assert.equal(result.summary.newInfections, 0);
});

test('settings come from the run\'s own metadata', () => {
  const result = summarizeRun(
    saved(4),
    chart({
      population: 1000,
      totals: growing(1),
      interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask: 0.8, selfiso: 0.8 }]
    })
  );
  assert.deepEqual(result.summary.steps, [
    { time: 12, text: 'Mask 80%, Self-isolation 80%' }
  ]);
});

test('a list of infected people counts distinct people, not the count field', () => {
  const result = summarizeRun(
    saved(5),
    chart({
      population: 1000,
      totals: growing(1).map((t) => t + 1),
      seeded: 99,
      metadata: { initial_infected_ids: ['7', '8'] }
    })
  );
  assert.equal(result.summary.seeded, 2);
  assert.equal(result.summary.newInfections, 71);
});

test('a chart without the people infected at the start is unreadable', () => {
  const c = chart({ population: 1000, totals: growing(1) });
  delete c.metadata.initial_infected_count;
  assert.deepEqual(summarizeRun(saved(6), c), { ok: false, reason: 'unreadable' });
});

test('a chart that is cut short or contradicts itself is unreadable, never zero', () => {
  const good = chart({ population: 1000, totals: growing(3) });
  const truncated = { ...good, states: good.states.slice(0, 10) };
  assert.equal(summarizeRun(saved(7), truncated).reason, 'unreadable');
  const wrongSusceptible = {
    ...good,
    states: good.states.map((s, i) => (i === 5 ? { ...s, Susceptible: 5 } : s))
  };
  assert.equal(summarizeRun(saved(8), wrongSusceptible).reason, 'unreadable');
  for (const junk of [null, undefined, 'x', 3, [], {}]) {
    assert.equal(summarizeRun(saved(9), junk).ok, false);
  }
});

test('a run whose statistics are not stored yet is still processing', () => {
  assert.deepEqual(
    summarizeRun(saved(10), { metadata: { initial_infected_count: 1 } }),
    { ok: false, reason: 'processing' }
  );
  assert.deepEqual(summarizeRun(saved(10), { iot: [], states: [] }), {
    ok: false,
    reason: 'processing'
  });
});

test('a run without a readable list of interventions has steps null', () => {
  const c = chart({ population: 1000, totals: growing(1) });
  c.metadata.interventions = undefined;
  assert.equal(summarizeRun(saved(11), c).summary.steps, null);
});

// ----------------------------------------------------------------- grouping

function run(simId, newInfections, over = {}) {
  const summary = {
    simId,
    name: 'Untitled Run',
    createdAt: null,
    population: 1000,
    seeded: 1,
    lengthHours: 720,
    newInfections,
    peakHour: 100,
    peakInfected: 10,
    peakNotReached: false,
    outcome: 'spread',
    steps: [],
    closedIds: [],
    virus: 'COVID-19 Delta',
    dmpMode: 'auto',
    seedMode: 'random',
    ...over
  };
  // The exact keys a run carries follow its words unless a test sets them.
  if (!('virusKey' in over)) summary.virusKey = JSON.stringify([summary.virus]);
  if (!('settingsKey' in over)) {
    summary.settingsKey =
      summary.steps === null
        ? null
        : summary.steps.map((step) => `${step.time}:${step.text}`).join(';');
  }
  return summary;
}
const MASK = [{ time: 12, text: 'Mask 40%' }];

test('runs with the same settings share a group, the others do not', () => {
  const groups = groupRuns([
    run(1, 5),
    run(2, 9),
    run(3, 4, { steps: MASK }),
    run(4, 4, { seeded: 2 }),
    run(5, 4, { lengthHours: 336 }),
    run(6, 4, { population: 2000 })
  ]);
  assert.equal(groups.length, 5);
  const baseline = groups.find((g) => g.n === 2);
  assert.deepEqual(
    baseline.runs.map((r) => r.simId),
    [1, 2]
  );
});

test('a group reports its count, range and (from three runs) median', () => {
  const [group] = groupRuns([
    run(1, 0),
    run(2, 2),
    run(3, 3),
    run(4, 337),
    run(5, 687)
  ]);
  assert.equal(group.n, 5);
  assert.equal(group.min, 0);
  assert.equal(group.max, 687);
  assert.equal(group.median, 3);
  const [two] = groupRuns([run(1, 4), run(2, 9)]);
  assert.equal(two.median, null);
  const [one] = groupRuns([run(1, 4)]);
  assert.equal(one.median, null);
  assert.equal(one.n, 1);
  const [even] = groupRuns([run(1, 1), run(2, 2), run(3, 4), run(4, 7)]);
  assert.equal(even.median, 3); // (2 + 4) / 2
  const [half] = groupRuns([run(1, 1), run(2, 2), run(3, 3), run(4, 4)]);
  assert.equal(half.median, 2.5); // a half is a half, not rounded to a whole run
});

test('runs inside a group go from fewest to most new infections, ties by run number', () => {
  const [group] = groupRuns([run(9, 5), run(2, 5), run(4, 1)]);
  assert.deepEqual(
    group.runs.map((r) => r.simId),
    [4, 2, 9]
  );
});

test('no intervention comes first, runs without recorded settings last', () => {
  const groups = groupRuns([
    run(1, 1, { steps: null }),
    run(2, 1, { steps: [{ time: 84, text: 'Mask 40%' }] }),
    run(3, 1, { steps: [{ time: 12, text: 'Mask 80%' }] }),
    run(4, 1, { steps: [{ time: 12, text: 'Mask 40%' }] }),
    run(5, 1)
  ]);
  assert.deepEqual(
    groups.map((g) => g.runs[0].simId),
    [5, 4, 3, 2, 1]
  );
});

test('the group key does not mix runs whose settings are not recorded with none', () => {
  assert.notEqual(groupKey(run(1, 1, { steps: null })), groupKey(run(1, 1)));
});

test('rows say only what differs from row to row', () => {
  const same = groupRuns([run(1, 1), run(2, 1, { steps: MASK })]);
  const varies = variesAcross(same);
  assert.deepEqual(varies, {
    seeded: false,
    length: false,
    population: false,
    virus: false,
    dmpMode: false,
    seedMode: false
  });
  assert.equal(rowTitle(same[0], varies), 'No intervention');
  assert.equal(rowTitle(same[1], varies), 'From hour 12: Mask 40%');
  assert.deepEqual(commonFacts(same), {
    lengthHours: 720,
    seeded: 1,
    population: 1000,
    virus: 'COVID-19 Delta'
  });

  const mixed = groupRuns([
    run(1, 1),
    run(2, 1, { seeded: 10 }),
    run(3, 1, { lengthHours: 336 }),
    run(4, 1, { population: 54042 })
  ]);
  const v = variesAcross(mixed);
  assert.deepEqual(v, {
    seeded: true,
    length: true,
    population: true,
    virus: false,
    dmpMode: false,
    seedMode: false
  });
  assert.deepEqual(commonFacts(mixed), {
    lengthHours: null,
    seeded: null,
    population: null,
    virus: 'COVID-19 Delta'
  });
  assert.equal(
    rowTitle(mixed.find((g) => g.seeded === 10), v),
    'No intervention · 30 days · 10 people infected at the start · 1,000 people simulated'
  );
});

test('one person simulated is singular', () => {
  assert.equal(formatPeopleSimulated(1), '1 person simulated');
  assert.equal(formatPeopleSimulated(0), '0 people simulated');
  assert.equal(formatPeopleSimulated(52352), '52,352 people simulated');
});

test('durations are put in days when whole', () => {
  assert.equal(formatDuration(24), '1 day');
  assert.equal(formatDuration(720), '30 days');
  assert.equal(formatDuration(84), '84 hours');
  assert.equal(formatDuration(1), '1 hour');
  assert.equal(formatDuration(12.5), '12.5 hours');
});

test('no runs, no groups', () => {
  assert.deepEqual(groupRuns([]), []);
  assert.deepEqual(commonFacts([]), {
    lengthHours: null,
    seeded: null,
    population: null,
    virus: null
  });
});

test('runs that closed places, or used another virus or DMP mode, are other settings', () => {
  const groups = groupRuns([
    run(1, 5),
    run(2, 5, { closedIds: ['1', '2', '3'] }),
    run(3, 5, { virus: 'COVID-19 Omicron' }),
    run(4, 5, { dmpMode: 'off' })
  ]);
  assert.equal(groups.length, 4);
  for (const group of groups) assert.equal(group.n, 1);
});

test('closed places are always in the row title; virus and DMP mode only when rows differ', () => {
  const groups = groupRuns([
    run(1, 5),
    run(2, 5, { closedIds: ['7'] }),
    run(3, 5, {
      closedIds: Array.from({ length: 12 }, (_, i) => String(i + 1))
    }),
    run(4, 5, { virus: 'COVID-19 Omicron', dmpMode: 'off' })
  ]);
  const v = variesAcross(groups);
  assert.equal(v.virus, true);
  assert.equal(v.dmpMode, true);
  const titles = groups.map((g) => rowTitle(g, v)).sort();
  assert.deepEqual(titles, [
    'No intervention · 1 place closed (id 7) · COVID-19 Delta · DMP mode auto',
    'No intervention · 12 places closed (ids 1, 2, 3, ...) · COVID-19 Delta · DMP mode auto',
    'No intervention · COVID-19 Delta · DMP mode auto',
    'No intervention · COVID-19 Omicron · DMP mode off'
  ]);
  const same = groupRuns([run(1, 5), run(2, 5, { closedIds: ['4', '9'] })]);
  assert.equal(
    rowTitle(same.find((g) => g.closedIds.length === 2), variesAcross(same)),
    'No intervention · 2 places closed (ids 4, 9)'
  );
});

test('a run that closed places is not the "no intervention" row, and comes after it', () => {
  const groups = groupRuns([run(1, 5, { closedIds: ['1', '2', '3'] }), run(2, 5)]);
  assert.equal(groups[0].closedIds.length, 0);
  assert.equal(groups[1].closedIds.length, 3);
});

test('the model of a run is read from its metadata', () => {
  assert.deepEqual(
    readModel({
      disabled_poi_ids: ['5', ' 7 ', '5', '', 9],
      disease_name: 'COVID-19',
      variants: ['Delta'],
      dmp_mode: 'auto',
      randseed: true,
      random_seed_behavior: 'random'
    }),
    {
      closedIds: ['5', '7', '9'],
      virus: 'COVID-19 Delta',
      virusKey: '["COVID-19","Delta"]',
      dmpMode: 'auto',
      seedMode: 'random'
    }
  );
  assert.deepEqual(readModel({ variants: ['Omicron', 'Delta', 7, ' '] }), {
    closedIds: [],
    virus: 'Delta, Omicron',
    virusKey: '["","Delta","Omicron"]',
    dmpMode: '',
    seedMode: ''
  });
  // Sorted, not reversed or left as listed.
  assert.equal(readModel({ variants: ['B', 'C', 'A'] }).virus, 'A, B, C');
  for (const junk of [null, undefined, 'x', 3, [], {}]) {
    assert.deepEqual(readModel(junk), {
      closedIds: [],
      virus: '',
      virusKey: '[""]',
      dmpMode: '',
      seedMode: ''
    });
  }
  assert.deepEqual(readModel({ disabled_poi_ids: 'all' }).closedIds, []);
});

test('a summarized run carries its model', () => {
  const result = summarizeRun(
    saved(20),
    chart({
      population: 1000,
      totals: growing(1),
      metadata: {
        disabled_poi_ids: ['3', '4'],
        disease_name: 'COVID-19',
        variants: ['Delta'],
        dmp_mode: 'required'
      }
    })
  );
  assert.deepEqual(result.summary.closedIds, ['3', '4']);
  assert.equal(result.summary.virus, 'COVID-19 Delta');
  assert.equal(result.summary.dmpMode, 'required');
});

test('a fixed random seed is another setting, and said when rows differ', () => {
  const groups = groupRuns([
    run(1, 5),
    run(2, 5),
    run(3, 5, { seedMode: 'deterministic:0' })
  ]);
  assert.equal(groups.length, 2);
  const v = variesAcross(groups);
  assert.equal(v.seedMode, true);
  assert.deepEqual(groups.map((g) => rowTitle(g, v)).sort(), [
    'No intervention · fixed seed',
    'No intervention · random seed'
  ]);
});

test('the random seed setting is read from either field', () => {
  const mode = (metadata) => readModel(metadata).seedMode;
  assert.equal(mode({ random_seed_behavior: 'deterministic:7' }), 'deterministic:7');
  assert.equal(mode({ randseed: true }), 'random');
  assert.equal(mode({ randseed: false }), 'deterministic');
  assert.equal(mode({ random_seed_behavior: ' ', randseed: 'yes' }), '');
});

test('a variant named with a comma is not the same as two variants', () => {
  const model = (variants) => readModel({ disease_name: 'COVID-19', variants });
  const one = model(['Delta', 'Epsilon, Gamma']);
  const two = model(['Delta', 'Epsilon', 'Gamma']);
  // The words are the same; the key is not, so they are two settings.
  assert.equal(one.virus, two.virus);
  const groups = groupRuns([run(1, 5, one), run(2, 5, two)]);
  assert.equal(groups.length, 2);
});

test('closed places that are not a list are unknown, not "none closed"', () => {
  const read = (disabled_poi_ids) =>
    summarizeRun(
      saved(30),
      chart({
        population: 1000,
        totals: growing(2),
        metadata: { disabled_poi_ids }
      })
    );
  for (const bad of ['7', 7, { 7: true }, true]) {
    assert.deepEqual(read(bad), { ok: false, reason: 'unreadable' }, `${bad}`);
  }
  for (const fine of [undefined, null, [], ['7']]) {
    assert.equal(read(fine).ok, true, JSON.stringify(fine));
  }
});

// --------------------------------------------------------------------- axis

test('the axis holds the largest count in 1, 2 or 5 times a power of ten', () => {
  assert.equal(axisMaxFor(0), 10);
  assert.equal(axisMaxFor(10), 10);
  assert.equal(axisMaxFor(11), 20);
  assert.equal(axisMaxFor(20), 20);
  assert.equal(axisMaxFor(21), 50);
  assert.equal(axisMaxFor(51), 100);
  assert.equal(axisMaxFor(1000), 1000);
  assert.equal(axisMaxFor(1396), 2000);
  assert.equal(axisMaxFor(17754), 20000);
  assert.equal(axisMaxFor(60000), 100000);
});

test('the axis maximum always holds the largest count', () => {
  for (const value of [0, 1, 9, 10, 11, 99, 100, 101, 499, 500, 501, 1999, 2000, 2001, 4999, 5000, 5001, 54042]) {
    assert.ok(axisMaxFor(value) >= value, `${value}`);
    assert.ok(axisMaxFor(value) >= 10, `${value}`);
  }
});

test('ticks are 0, 1 and the powers of ten that fit', () => {
  assert.deepEqual(axisTicks(10), [0, 1, 10]);
  assert.deepEqual(axisTicks(20), [0, 1, 10]);
  assert.deepEqual(axisTicks(10000), [0, 1, 10, 100, 1000, 10000]);
  assert.deepEqual(axisTicks(20000), [0, 1, 10, 100, 1000, 10000]);
});

test('zero sits at the left edge and the maximum at the right, in order between', () => {
  assert.equal(axisPosition(0, 1000), 0);
  assert.equal(axisPosition(1000, 1000), 1);
  let last = -1;
  for (const value of [0, 1, 2, 3, 12, 337, 687, 1000]) {
    const position = axisPosition(value, 1000);
    assert.ok(position > last, `${value}`);
    last = position;
  }
  // Out-of-range values are held at the edges, never drawn outside the plot.
  assert.equal(axisPosition(-5, 1000), 0);
  assert.equal(axisPosition(5000, 1000), 1);
});

test('a power of ten sits where a log axis puts it', () => {
  // log10(1 + 99) / log10(1 + 9999) is not 1/2: the axis is log10(1 + count).
  assert.ok(Math.abs(axisPosition(99, 9999) - 0.5) < 1e-12);
});

test('overlapping dots go on different lanes, separate ones share a lane', () => {
  const { lanes, count } = assignLanes([0.5, 0.5, 0.5, 0.9, 0.1], 0.02);
  assert.equal(count, 3);
  assert.equal(new Set(lanes.slice(0, 3)).size, 3);
  assert.equal(lanes[3], 0);
  assert.equal(lanes[4], 0);
  assert.deepEqual(assignLanes([], 0.02), { lanes: [], count: 0 });
});

test('dots exactly one gap apart do not need another lane', () => {
  // Exact binary fractions, so the comparison at the edge is not float noise.
  assert.equal(assignLanes([0.25, 0.5], 0.25).count, 1);
  assert.equal(assignLanes([0.25, 0.4999], 0.25).count, 2);
});

// ------------------------------------------------------- random inputs (seeded)

// A small deterministic generator, so a failure can be reproduced.
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// The schedule of a run as the grouping reads it: not recorded, or the exact one.
const settingsOf = (r) => (r.steps === null ? 'not recorded' : r.settingsKey);

test('grouping puts every run in exactly one group, with sound statistics (300 random sets)', () => {
  const next = rng(20261130);
  for (let round = 0; round < 300; round += 1) {
    const count = 1 + Math.floor(next() * 40);
    const runs = [];
    for (let i = 0; i < count; i += 1) {
      const stepChoices = [
        [],
        [{ time: 12, text: 'Mask 40%' }],
        [{ time: 48, text: 'Lockdown 50%' }],
        null
      ];
      const steps = stepChoices[Math.floor(next() * stepChoices.length)];
      // The exact schedule follows the words, except that a schedule with
      // a level a little off reads the same in words and is another setting.
      const settingsKey =
        steps === null
          ? null
          : steps.map((step) => `${step.time}:${step.text}`).join(';') +
            (steps.length > 0 && next() < 0.3 ? '+' : '');
      runs.push(
        run(i + 1, Math.floor(next() ** 3 * 20000), {
          steps,
          settingsKey,
          seeded: 1 + Math.floor(next() * 2),
          lengthHours: next() < 0.8 ? 720 : 336,
          closedIds: next() < 0.8 ? [] : ['3'],
          virus: next() < 0.9 ? 'COVID-19 Delta' : 'COVID-19 Omicron',
          seedMode: next() < 0.9 ? 'random' : 'deterministic:0'
        })
      );
    }
    const groups = groupRuns(runs);
    const seen = groups.flatMap((g) => g.runs.map((r) => r.simId)).sort((a, b) => a - b);
    assert.deepEqual(seen, runs.map((r) => r.simId).sort((a, b) => a - b));
    assert.equal(new Set(groups.map((g) => g.key)).size, groups.length);
    for (const g of groups) {
      assert.equal(g.n, g.runs.length);
      assert.equal(g.min, g.runs[0].newInfections);
      assert.equal(g.max, g.runs[g.runs.length - 1].newInfections);
      assert.ok(g.min <= g.max);
      if (g.median !== null) {
        assert.ok(g.n >= 3 && g.steps !== null);
        assert.ok(g.min <= g.median && g.median <= g.max);
      } else {
        assert.ok(g.n < 3 || g.steps === null);
      }
      for (const r of g.runs) assert.equal(groupKey(r), g.key);
      // Every member agrees on each setting, field by field and not through
      // groupKey, which built the groups.
      for (const r of g.runs) {
        assert.equal(settingsOf(r), settingsOf(g.runs[0]));
        assert.deepEqual(r.steps, g.steps);
        assert.equal(r.seeded, g.seeded);
        assert.equal(r.lengthHours, g.lengthHours);
        assert.equal(r.population, g.population);
        assert.deepEqual(r.closedIds, g.closedIds);
        assert.equal(r.virusKey, g.virusKey);
        assert.equal(r.dmpMode, g.dmpMode);
        assert.equal(r.seedMode, g.seedMode);
      }
    }
    // And two groups never share all of them. The exact schedule tells groups
    // apart whose words are the same.
    const signature = (g) =>
      JSON.stringify([
        settingsOf(g.runs[0]),
        g.seeded,
        g.lengthHours,
        g.population,
        g.closedIds,
        g.virusKey,
        g.dmpMode,
        g.seedMode
      ]);
    assert.equal(new Set(groups.map(signature)).size, groups.length);
    // The same input in another order gives the same groups.
    const shuffled = [...runs].sort(() => next() - 0.5);
    assert.deepEqual(
      groupRuns(shuffled).map((g) => [g.key, g.runs.map((r) => r.simId)]),
      groups.map((g) => [g.key, g.runs.map((r) => r.simId)])
    );
  }
});

test('axis positions stay in 0..1 and lanes never let two dots overlap (300 random rows)', () => {
  const next = rng(7);
  for (let round = 0; round < 300; round += 1) {
    const count = 1 + Math.floor(next() * 40);
    const values = Array.from({ length: count }, () =>
      next() < 0.2 ? 0 : Math.floor(next() ** 4 * 100000)
    );
    const axisMax = axisMaxFor(Math.max(...values));
    const positions = values.map((v) => axisPosition(v, axisMax));
    for (const p of positions) assert.ok(p >= 0 && p <= 1, `${p}`);
    const { lanes, count: laneCount } = assignLanes(positions, 0.03);
    assert.equal(lanes.length, positions.length);
    assert.equal(laneCount, Math.max(...lanes) + 1);
    for (let a = 0; a < positions.length; a += 1) {
      for (let b = a + 1; b < positions.length; b += 1) {
        if (lanes[a] === lanes[b]) {
          assert.ok(Math.abs(positions[a] - positions[b]) >= 0.03 - 1e-12, `${positions[a]} ${positions[b]}`);
        }
      }
    }
  }
});

test('junk chart data never throws, it is just unreadable (400 random charts)', () => {
  const next = rng(99);
  const junk = [null, undefined, NaN, Infinity, -1, 0, 1.5, 'x', '', [], {}, [null], [[]], true];
  const pick = () => junk[Math.floor(next() * junk.length)];
  for (let round = 0; round < 400; round += 1) {
    const good = chart({ population: 1000, totals: growing(2, 30) });
    const broken = JSON.parse(JSON.stringify(good));
    const target = [broken.iot, broken.states, broken.metadata][Math.floor(next() * 3)];
    const holder = Array.isArray(target) ? target[Math.floor(next() * target.length)] : target;
    const keys = Object.keys(holder);
    holder[keys[Math.floor(next() * keys.length)]] = pick();
    if (next() < 0.2) broken.metadata = pick();
    if (next() < 0.1) broken.iot = pick();
    let result;
    assert.doesNotThrow(() => {
      result = summarizeRun(saved(round + 1), broken);
    });
    assert.equal(typeof result.ok, 'boolean');
    if (result.ok) {
      const s = result.summary;
      assert.ok(Number.isFinite(s.newInfections) && s.newInfections >= 0);
      assert.ok(Number.isFinite(s.population) && s.population > 0);
      assert.ok(s.newInfections <= s.population);
    }
  }
});

test('odd metadata never throws in readSteps or readModel (400 random values)', () => {
  const next = rng(5);
  const junk = [null, undefined, NaN, -1, 0, 2, 'x', [], {}, [null], [{}], [{ time: 'a' }], [{ time: 1, mask: {} }], { interventions: 5 }];
  for (let round = 0; round < 400; round += 1) {
    const value = junk[Math.floor(next() * junk.length)];
    const metadata = next() < 0.5 ? value : { interventions: value, disabled_poi_ids: value, variants: value, dmp_mode: value, disease_name: value };
    assert.doesNotThrow(() => readSteps(metadata, [1, 2, 3]));
    assert.doesNotThrow(() => readModel(metadata));
  }
});

// ---------------------------------------- the review's findings, one test each

test('runs that closed different places are different settings even with the same count', () => {
  const closed = (ids) =>
    summarizeRun(
      saved(ids[0].length),
      chart({ population: 1000, totals: growing(2), metadata: { disabled_poi_ids: ids } })
    ).summary;
  const school = closed(['school']);
  const hospital = closed(['hospital']);
  assert.equal(groupRuns([school, hospital]).length, 2);
  // The same places in another order are the same setting.
  const a = closed(['school', 'bar']);
  const b = closed(['bar', 'school']);
  assert.equal(groupKey({ ...a, simId: 1 }), groupKey({ ...b, simId: 2 }));
  assert.equal(groupRuns([a, b]).length, 1);
});

test('rows that would carry the same title are numbered', () => {
  const groups = groupRuns([
    // The title names the first three ids, so these two read the same.
    run(1, 5, { closedIds: ['1', '2', '3', '4'] }),
    run(2, 5, { closedIds: ['1', '2', '3', '5'] }),
    run(3, 5)
  ]);
  const titles = rowTitles(groups, variesAcross(groups));
  const values = [...titles.values()];
  assert.equal(new Set(values).size, 3);
  assert.equal(titles.size, 3);
  assert.ok(values.some((t) => t.endsWith('· variant 1')));
  assert.ok(values.some((t) => t.endsWith('· variant 2')));
  assert.ok(values.includes('No intervention'));
});

test('a negative or impossible recovered count makes the run unreadable', () => {
  const base = () => chart({ population: 100, totals: growing(1, 30), recovered: growing(1, 30).map(() => 0) });
  const withState = (patch) => {
    const c = base();
    c.states[10] = { ...c.states[10], ...patch };
    return c;
  };
  assert.equal(summarizeRun(saved(1), base()).ok, true);
  for (const patch of [
    { Recovered: -100 },
    { Recovered: 101 },
    { Recovered: 1.5 },
    { Recovered: '3' },
    { Removed: -1 },
    { Removed: 500 },
    // together they exceed everyone who was ever infected by that hour
    { Recovered: 8, Removed: 8 }
  ]) {
    assert.equal(summarizeRun(saved(2), withState(patch)).ok, false, JSON.stringify(patch));
  }
  // Absent terminal counts are allowed (older runs).
  const absent = base();
  for (const state of absent.states) {
    delete state.Recovered;
    delete state.Removed;
  }
  assert.equal(summarizeRun(saved(3), absent).ok, true);
});

test('the review\'s own example: one hour, Recovered -100, is unreadable', () => {
  const c = {
    iot: [{ time: 1, Delta: 1 }],
    states: [{ time: 1, Susceptible: 99, Recovered: -100, Removed: 0 }],
    ages: [],
    sexes: [],
    metadata: { initial_infected_count: 1, interventions: [NEUTRAL] }
  };
  assert.equal(summarizeRun(saved(1), c).ok, false);
});

const TIMES = Array.from({ length: 72 }, (_, i) => i + 1);

test('levels that differ in a late decimal are different settings, though the words agree', () => {
  const at = (mask) =>
    readScheduleKey({ interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask }] }, TIMES);
  assert.notEqual(at(0.4001), at(0.4002));
  assert.equal(at(0.4), at(0.4));
  // The words do round them together: that is why the key is not the words.
  const words = (mask) =>
    readSteps({ interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask }] }, TIMES);
  assert.deepEqual(words(0.4001), words(0.4002));
  // Capacity multipliers too.
  const cap = (capacity) =>
    readScheduleKey({ interventions: [NEUTRAL, { ...NEUTRAL, time: 5, capacity }] }, TIMES);
  assert.notEqual(cap(0.501), cap(0.502));
});

test('the same schedule written differently has the same key', () => {
  const plain = readScheduleKey({ interventions: [NEUTRAL] }, TIMES);
  assert.equal(plain, '');
  // A row that changes nothing is no change.
  assert.equal(
    readScheduleKey({ interventions: [NEUTRAL, { ...NEUTRAL, time: 5 }] }, TIMES),
    plain
  );
  // Of rows at the same hour the last one holds.
  const lastWins = readScheduleKey(
    { interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask: 0.9 }, { ...NEUTRAL, time: 12, mask: 0.4 }] },
    TIMES
  );
  const single = readScheduleKey(
    { interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask: 0.4 }] },
    TIMES
  );
  assert.equal(lastWins, single);
  // The order of the rows in the list does not matter, their hours do.
  const reversed = readScheduleKey(
    { interventions: [{ ...NEUTRAL, time: 12, mask: 0.4 }, NEUTRAL] },
    TIMES
  );
  assert.equal(reversed, single);
  // A missing level is "off".
  assert.equal(
    readScheduleKey({ interventions: [{ time: 0 }, { time: 12, mask: 0.4 }] }, TIMES),
    single
  );
});

test('a change after the run ended is not a setting of the run', () => {
  const late = readScheduleKey(
    { interventions: [NEUTRAL, { ...NEUTRAL, time: 500, mask: 0.4 }] },
    TIMES
  );
  assert.equal(late, '');
});

test('a first row that starts later still holds from the start, as in the simulator', () => {
  // Rows [mask 0.5 at hour 5, nothing at hour 9]: the simulator uses the first
  // row until hour 9, so the run has mask 0.5 from the start until hour 9.
  const key = readScheduleKey(
    { interventions: [{ ...NEUTRAL, time: 5, mask: 0.5 }, { ...NEUTRAL, time: 9 }] },
    TIMES
  );
  assert.equal(key, '0:0.5,0,0,0,1;9:0,0,0,0,1');
  const steps = readSteps(
    { interventions: [{ ...NEUTRAL, time: 5, mask: 0.5 }, { ...NEUTRAL, time: 9 }] },
    TIMES
  );
  assert.deepEqual(steps.map((step) => step.time), [0, 9]);
});

test('an unreadable list has no key', () => {
  for (const metadata of [null, {}, { interventions: [] }, { interventions: [NEUTRAL, { ...NEUTRAL, time: -1 }] }, { interventions: 'x' }]) {
    assert.equal(readScheduleKey(metadata, TIMES), null);
  }
});

test('a median that is a half is shown as a half', () => {
  assert.equal(formatMedian(2.5), '2.5');
  assert.equal(formatMedian(3), '3');
  assert.equal(formatMedian(1234.5), '1,234.5');
  assert.equal(formatMedian(1234), '1,234');
});

test('the axis helpers end for any input', () => {
  assert.equal(axisMaxFor(NaN), 10);
  assert.equal(axisMaxFor(-5), 10);
  assert.equal(axisMaxFor(Infinity), 10);
  assert.equal(axisMaxFor(Number.MAX_VALUE), 1e12);
  assert.equal(axisMaxFor(1e12), 1e12);
  assert.deepEqual(axisTicks(Infinity), [0, 1]);
  assert.deepEqual(axisTicks(NaN), [0, 1]);
  assert.ok(axisTicks(axisMaxFor(Number.MAX_VALUE)).length <= 14);
  assert.equal(axisPosition(NaN, 100), 0);
  assert.equal(axisPosition(5, NaN), 0);
  assert.equal(axisPosition(5, 0), 0);
});

test('dots on one lane are a dot apart whatever the width of the track', () => {
  assert.equal(minLaneGap(300), DOT_SPACING_PX / 300);
  assert.equal(minLaneGap(560), DOT_SPACING_PX / 560);
  for (const width of [0, -5, NaN, Infinity, DOT_SPACING_PX]) {
    assert.equal(minLaneGap(width), 1);
  }
  // On a 300 px track, 3.2% apart (9.6 px) is too close for one lane.
  const positions = [0.5, 0.532];
  assert.equal(assignLanes(positions, minLaneGap(300)).count, 2);
  assert.equal(assignLanes(positions, minLaneGap(900)).count, 1);
});

// ---------------------------------------- boundaries found by mutation testing

test('two rows at hour 0: the last one holds, as in the simulator', () => {
  const key = readScheduleKey(
    {
      interventions: [
        { ...NEUTRAL, time: 0, mask: 0.9 },
        { ...NEUTRAL, time: 0, mask: 0.4 }
      ]
    },
    TIMES
  );
  assert.equal(key, '0:0.4,0,0,0,1');
});

test('a change at the very last hour counts, one after it does not', () => {
  const at = (time) =>
    readScheduleKey({ interventions: [NEUTRAL, { ...NEUTRAL, time, mask: 0.4 }] }, TIMES);
  assert.equal(at(72), '72:0.4,0,0,0,1');
  assert.equal(at(73), '');
});

test('recovered and removed together may equal, but not exceed, everyone ever infected', () => {
  const totals = growing(1, 30); // 1, 2, 3 ... 30
  const base = () => chart({ population: 100, totals, recovered: totals.map(() => 0) });
  const at10 = totals[10]; // 11 people ever infected at that hour
  const ok = base();
  ok.states[10] = { ...ok.states[10], Recovered: at10 };
  assert.equal(summarizeRun(saved(1), ok).ok, true);
  const over = base();
  over.states[10] = { ...over.states[10], Recovered: at10 + 1 };
  assert.equal(summarizeRun(saved(2), over).ok, false);
  const split = base();
  split.states[10] = { ...split.states[10], Recovered: at10 - 3, Removed: 3 };
  assert.equal(summarizeRun(saved(3), split).ok, true);
  const splitOver = base();
  splitOver.states[10] = { ...splitOver.states[10], Recovered: at10 - 3, Removed: 4 };
  assert.equal(summarizeRun(saved(4), splitOver).ok, false);
});

test('an early peak followed by a small late rise is a peak, not a growing epidemic', () => {
  const hours = Array.from({ length: 72 }, (_, i) => i + 1);
  // Peak of 100 at hour 10, down to 5 by hour 40, up to 8 by hour 72.
  const active = hours.map((h) =>
    h <= 10 ? h * 10 : h <= 40 ? 100 - (h - 10) * (95 / 30) : 5 + (h - 40) * (3 / 32)
  );
  assert.equal(isPeakPending(hours, active), false);
});

test('a median is shown with one decimal at most', () => {
  assert.equal(formatMedian(1234.25), '1,234.3');
  assert.equal(formatMedian(0.5), '0.5');
});

test('a summarized run carries the exact settings key, and grouping uses it', () => {
  const withMask = (mask, simId) =>
    summarizeRun(
      saved(simId),
      chart({
        population: 1000,
        totals: growing(2),
        interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask }]
      })
    ).summary;
  const a = withMask(0.4001, 1);
  const b = withMask(0.4002, 2);
  const c = withMask(0.4001, 3);
  assert.equal(a.settingsKey, readScheduleKey({ interventions: [NEUTRAL, { ...NEUTRAL, time: 12, mask: 0.4001 }] }, TIMES.slice(0, 72)));
  assert.notEqual(a.settingsKey, b.settingsKey);
  // Same words for a and b, but different settings: two rows. a and c: one row.
  assert.deepEqual(a.steps, b.steps);
  const groups = groupRuns([a, b, c]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((g) => g.n).sort(), [1, 2]);
  const titles = rowTitles(groups, variesAcross(groups));
  assert.equal(new Set(titles.values()).size, 2);
});

test('a run without recorded interventions has no settings key and is its own kind of row', () => {
  const c = chart({ population: 1000, totals: growing(2) });
  c.metadata.interventions = undefined;
  const s = summarizeRun(saved(1), c).summary;
  assert.equal(s.settingsKey, null);
  assert.equal(s.steps, null);
  const baseline = summarizeRun(saved(2), chart({ population: 1000, totals: growing(2) })).summary;
  assert.equal(baseline.settingsKey, '');
  assert.equal(groupRuns([s, baseline]).length, 2);
});

test('two rows at the same later hour: the first holds until then, the last from then on', () => {
  const key = readScheduleKey(
    {
      interventions: [
        { ...NEUTRAL, time: 5, mask: 0.9 },
        { ...NEUTRAL, time: 5, mask: 0.4 }
      ]
    },
    TIMES
  );
  assert.equal(key, '0:0.9,0,0,0,1;5:0.4,0,0,0,1');
});

test('a recovered count above the people simulated is refused even with several variants', () => {
  // Two variants: the disease total (150) can pass the people (100), so a
  // recovered count of 101 is below the total but still more than everyone.
  const multi = (recovered) => ({
    iot: [
      { time: 1, Delta: 5 },
      { time: 2, Delta: 90, Omicron: 60 }
    ],
    states: [
      { time: 1, Susceptible: 95, Recovered: 0, Removed: 0 },
      { time: 2, Susceptible: 0, Recovered: recovered, Removed: 0 }
    ],
    ages: [],
    sexes: [],
    metadata: { initial_infected_count: 1, interventions: [NEUTRAL] }
  });
  assert.equal(summarizeRun(saved(1), multi(100)).ok, true);
  assert.equal(summarizeRun(saved(2), multi(101)).ok, false);
});

test('runs whose settings are not recorded get no median', () => {
  const [group] = groupRuns([
    run(1, 1, { steps: null }),
    run(2, 5, { steps: null }),
    run(3, 9, { steps: null })
  ]);
  assert.equal(group.n, 3);
  assert.equal(group.median, null);
  assert.deepEqual([group.min, group.max], [1, 9]);
});
