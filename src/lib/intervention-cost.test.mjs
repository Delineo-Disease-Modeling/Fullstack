import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  buildInterventionCost,
  COST_SCOPE_NOTE,
  describeAverted,
  describeHoursPerResident,
  formatCount,
  formatPersonHours,
  formatHoursPerResident,
  PERSON_HOUR_EXPLANATION,
  readMovementRedirects,
  readRunOutcome,
  looksUnfinished,
  readSeededCount,
  stepsAreOneHour
} = await import('./intervention-cost.ts');
const { computeOutcomeStats } = await import('./chartdata-client.ts');

// The outcome without its list of hours, for comparing the two numbers.
const pick = (o) =>
  o === null
    ? null
    : { population: o.population, newInfections: o.newInfections };

const hours = (n, start = 1) => Array.from({ length: n }, (_, i) => start + i);
const meta = (lockdown, selfiso, extra = {}) => ({
  movement_intervention_redirects: { lockdown, selfiso, capacity: 0, ...extra }
});

// A chart in the shape of /api/simdata/<id>/chartdata: the whole-run series
// `iot` (cumulative disease total per hour) and `states` (Susceptible per
// hour). Everybody is either susceptible or in the disease total, so the two
// move together: the new infections of the last hour are the only change.
// New infections = population - last Susceptible - initial infected.
function chart({
  population = 1928,
  seeded = 10,
  newInfections = 811,
  points = 168,
  metadata = { initial_infected_count: seeded }
} = {}) {
  const lastIndex = points - 1;
  return {
    iot: hours(points).map((time, i) => ({
      time,
      Delta: i === lastIndex ? seeded + newInfections : seeded
    })),
    ages: [],
    sexes: [],
    states: hours(points).map((time, i) => ({
      time,
      Susceptible:
        i === lastIndex
          ? population - seeded - newInfections
          : population - seeded
    })),
    metadata
  };
}
const withRedirects = (c, lockdown = 17304, selfiso = 0) => ({
  ...c,
  metadata: { ...c.metadata, ...meta(lockdown, selfiso) }
});
const intervention = () => withRedirects(chart({ newInfections: 811 }));
const baseline = () => chart({ newInfections: 991 });

test('the two counts are read from the metadata; capacity is ignored', () => {
  assert.deepEqual(readMovementRedirects(meta(17304, 0)), {
    lockdown: 17304,
    selfIsolation: 0
  });
  assert.deepEqual(readMovementRedirects(meta(0, 0, { capacity: 99 })), {
    lockdown: 0,
    selfIsolation: 0
  });
});

test('no field, or a field that is not usable, is not a cost', () => {
  assert.equal(readMovementRedirects(undefined), null);
  assert.equal(readMovementRedirects(null), null);
  assert.equal(readMovementRedirects('x'), null);
  assert.equal(readMovementRedirects([]), null);
  assert.equal(readMovementRedirects({}), null);
  assert.equal(
    readMovementRedirects({ movement_intervention_redirects: null }),
    null
  );
  assert.equal(
    readMovementRedirects({ movement_intervention_redirects: [1, 2] }),
    null
  );
  // One of the two missing.
  assert.equal(
    readMovementRedirects({ movement_intervention_redirects: { lockdown: 5 } }),
    null
  );
  assert.equal(
    readMovementRedirects({ movement_intervention_redirects: { selfiso: 5 } }),
    null
  );
});

test('a count must be a whole, non-negative number', () => {
  for (const bad of [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '5',
    null,
    undefined,
    true,
    2 ** 60
  ]) {
    assert.equal(
      readMovementRedirects(meta(bad, 0)),
      null,
      `lockdown ${String(bad)}`
    );
    assert.equal(
      readMovementRedirects(meta(0, bad)),
      null,
      `selfiso ${String(bad)}`
    );
  }
});

test('steps are one hour only when the smallest gap is exactly one hour', () => {
  assert.equal(stepsAreOneHour(hours(672)), true);
  assert.equal(stepsAreOneHour([0, 1, 2, 3]), true);
  // A missing point does not change the step.
  assert.equal(stepsAreOneHour([1, 2, 4, 5]), true);
  // Half-hour and two-hour steps are not person-hours.
  assert.equal(stepsAreOneHour([0.5, 1, 1.5, 2]), false);
  assert.equal(stepsAreOneHour([2, 4, 6, 8]), false);
  // A fractional gap anywhere makes the series unclear.
  assert.equal(stepsAreOneHour([1, 2, 3.5, 4.5]), false);
});

test('two points are enough, and float noise is tolerated but not a real fraction', () => {
  assert.equal(stepsAreOneHour([5, 6]), true);
  assert.equal(stepsAreOneHour([0, 1 + 5e-10]), true);
  assert.equal(stepsAreOneHour([0, 1 + 5e-9]), false);
  // The same tolerance on a longer gap that sits next to a one-hour gap.
  assert.equal(stepsAreOneHour([0, 1, 3 + 5e-9]), false);
  assert.equal(stepsAreOneHour([0, 1, 3 + 5e-10]), true);
});

test('the first point must be a number too', () => {
  assert.equal(stepsAreOneHour([null, 1, 2]), false);
  assert.equal(stepsAreOneHour(['0', 1, 2]), false);
  assert.equal(stepsAreOneHour([undefined, 1, 2]), false);
  assert.equal(stepsAreOneHour([Number.NaN, 1, 2]), false);
});

test('a series that cannot show the step is not accepted', () => {
  assert.equal(stepsAreOneHour([]), false);
  assert.equal(stepsAreOneHour([1]), false);
  assert.equal(stepsAreOneHour([1, 1, 2]), false);
  assert.equal(stepsAreOneHour([3, 2, 1]), false);
  assert.equal(stepsAreOneHour([1, Number.NaN, 3]), false);
  assert.equal(stepsAreOneHour([1, '2', 3]), false);
  assert.equal(stepsAreOneHour([1, undefined, 3]), false);
  assert.equal(stepsAreOneHour([1, null, 3]), false);
  assert.equal(stepsAreOneHour([1, 2, Number.POSITIVE_INFINITY]), false);
});

test('the outcome of a run: people in the zone and new infections', () => {
  assert.deepEqual(pick(readRunOutcome(chart({ newInfections: 811 }))), {
    population: 1928,
    newInfections: 811
  });
  assert.deepEqual(
    pick(
      readRunOutcome(chart({ population: 32289, seeded: 30, newInfections: 5 }))
    ),
    { population: 32289, newInfections: 5 }
  );
  // The hours of the series come with it.
  assert.deepEqual(readRunOutcome(chart({ points: 3 })).times, [1, 2, 3]);
});

test('the number of new infections is the one the comparison card above shows', () => {
  // Pinned for several shapes of chart: if the two ever drift apart, this fails.
  const shapes = [
    chart({ newInfections: 811 }),
    chart({ newInfections: 0 }),
    chart({ newInfections: 1918 }),
    chart({ population: 32289, seeded: 30, newInfections: 5 }),
    chart({
      seeded: 10,
      newInfections: 100,
      metadata: {
        initial_infected_ids: [
          '1',
          '2',
          '3',
          ' 4 ',
          '',
          '  ',
          '5',
          '6',
          '7',
          '8',
          '9',
          '10'
        ]
      }
    }),
    chart({
      seeded: 10,
      newInfections: 100,
      metadata: { initial_infected_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }
    })
  ];
  for (const c of shapes) {
    const mine = readRunOutcome(c);
    assert.notEqual(mine, null);
    assert.equal(mine.newInfections, computeOutcomeStats(c).newInfections);
  }
});

test('the people of a run are counted at the FIRST point, as the infection count is', () => {
  // The disease total grows every hour and Susceptible shrinks with it: the population is still
  // Susceptible(first) + disease(first), not the sum at some later point.
  const population = 1928;
  const seeded = 10;
  const growing = {
    iot: hours(50).map((time, i) => ({ time, Delta: seeded + i })),
    states: hours(50).map((time, i) => ({
      time,
      Susceptible: population - seeded - i
    })),
    metadata: { initial_infected_count: seeded }
  };
  assert.deepEqual(pick(readRunOutcome(growing)), {
    population: 1928,
    newInfections: 49
  });
});

test('everybody infected at the end (nobody susceptible) is a usable outcome', () => {
  // The whole zone infected: the last Susceptible count is exactly 0.
  assert.deepEqual(pick(readRunOutcome(chart({ newInfections: 1918 }))), {
    population: 1928,
    newInfections: 1918
  });
  // Nobody was susceptible even at the start (everyone seeded): population = the seeded people.
  const everyoneSeeded = chart({
    population: 10,
    seeded: 10,
    newInfections: 0
  });
  assert.deepEqual(pick(readRunOutcome(everyoneSeeded)), {
    population: 10,
    newInfections: 0
  });
});

test('a run in which nobody was newly infected is a real zero', () => {
  assert.deepEqual(pick(readRunOutcome(chart({ newInfections: 0 }))), {
    population: 1928,
    newInfections: 0
  });
});

test('missing chart data is refused, never turned into a zero', () => {
  const empty = { iot: [], states: [], metadata: {} };
  assert.equal(readRunOutcome(empty), null);
  assert.equal(readRunOutcome({ ...chart(), states: [] }), null);
  assert.equal(readRunOutcome({ ...chart(), iot: [] }), null);
  const noStates = chart();
  delete noStates.states;
  assert.equal(readRunOutcome(noStates), null);
  const noIot = chart();
  delete noIot.iot;
  assert.equal(readRunOutcome(noIot), null);
  for (const bad of [null, undefined, 'x', 5, [], {}]) {
    assert.equal(readRunOutcome(bad), null, String(bad));
  }
});

test('a chart with a broken point or count is refused', () => {
  const c = chart();
  assert.equal(readRunOutcome({ ...c, iot: [null, ...c.iot] }), null);
  assert.equal(readRunOutcome({ ...c, iot: [...c.iot, 5] }), null);
  assert.equal(readRunOutcome({ ...c, states: [...c.states, null] }), null);
  // Susceptible missing, not a number, not finite, negative.
  for (const bad of [
    undefined,
    null,
    '1000',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -1
  ]) {
    const first = {
      ...c,
      states: [{ time: 1, Susceptible: bad }, ...c.states.slice(1)]
    };
    assert.equal(readRunOutcome(first), null, `first ${String(bad)}`);
    const last = {
      ...c,
      states: [...c.states.slice(0, -1), { time: 168, Susceptible: bad }]
    };
    assert.equal(readRunOutcome(last), null, `last ${String(bad)}`);
  }
  // More susceptible people at the end than there were people at the start.
  const grew = {
    ...c,
    states: [...c.states.slice(0, -1), { time: 168, Susceptible: 5000 }]
  };
  assert.equal(readRunOutcome(grew), null);
});

test('the initial infected are read as the comparison card reads them, and never guessed', () => {
  assert.equal(readSeededCount({ initial_infected_count: 10 }), 10);
  assert.equal(readSeededCount({ initial_infected_count: 0 }), 0);
  assert.equal(readSeededCount({ initial_infected_ids: ['1', '2', '3'] }), 3);
  assert.equal(readSeededCount({ initial_infected_ids: [1, 2] }), 2);
  // blanks do not count
  assert.equal(
    readSeededCount({ initial_infected_ids: ['1', '', '  ', ' 2 '] }),
    2
  );
  // a list wins over a count, even an empty list
  assert.equal(
    readSeededCount({
      initial_infected_ids: ['1', '2'],
      initial_infected_count: 9
    }),
    2
  );
  assert.equal(
    readSeededCount({ initial_infected_ids: [], initial_infected_count: 9 }),
    0
  );
  // the same person twice is not two people
  assert.equal(readSeededCount({ initial_infected_ids: ['p', 'p'] }), null);
  assert.equal(readSeededCount({ initial_infected_ids: [1, '1'] }), null);
  assert.equal(readSeededCount({ initial_infected_ids: [' a ', 'a'] }), null);
  assert.equal(readSeededCount({ initial_infected_ids: ['', '  '] }), 0);
  // neither given, or not usable
  for (const bad of [
    undefined,
    null,
    'x',
    5,
    [],
    {},
    { initial_infected_count: -1 },
    { initial_infected_count: 1.5 },
    { initial_infected_count: '10' },
    { initial_infected_count: Number.NaN },
    { initial_infected_ids: 'abc' },
    { initial_infected_ids: ['1', null] },
    { initial_infected_ids: ['1', { toString: null }] },
    { initial_infected_ids: [true] }
  ]) {
    assert.equal(readSeededCount(bad), null, JSON.stringify(bad));
  }
});

test('a run whose seed information is missing or impossible is refused, not read as zero or as a clamped number', () => {
  // no seed information: the initial infected would be counted as new infections
  assert.equal(readRunOutcome(chart({ metadata: {} })), null);
  const noMetadata = chart();
  delete noMetadata.metadata;
  assert.equal(readRunOutcome(noMetadata), null);
  // more initial infected than people ever infected: the clamp would hide it as a 0
  assert.equal(
    readRunOutcome(
      chart({ metadata: { initial_infected_count: 1000 }, newInfections: 5 })
    ),
    null
  );
  assert.equal(
    readRunOutcome(
      chart({
        metadata: {
          initial_infected_ids: [
            'a',
            'b',
            'c',
            'd',
            'e',
            'f',
            'g',
            'h',
            'i',
            'j',
            'k'
          ]
        },
        newInfections: 0
      })
    ),
    null
  );
  // exactly as many as ever infected is a real zero
  assert.deepEqual(
    pick(readRunOutcome(chart({ seeded: 10, newInfections: 0 }))),
    { population: 1928, newInfections: 0 }
  );
});

test('a series that is cut short, out of step or out of order is refused', () => {
  // two disease points, but one state point: the last Susceptible would be read at the wrong hour
  const truncated = {
    iot: [
      { time: 1, Delta: 10 },
      { time: 2, Delta: 20 }
    ],
    states: [{ time: 1, Susceptible: 90 }],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(truncated), null);
  assert.equal(
    readRunOutcome({
      ...truncated,
      states: [
        { time: 1, Susceptible: 90 },
        { time: 2, Susceptible: 80 }
      ]
    }) !== null,
    true
  );
  // same length, other hours
  assert.equal(
    readRunOutcome({
      ...truncated,
      states: [
        { time: 1, Susceptible: 90 },
        { time: 3, Susceptible: 80 }
      ]
    }),
    null
  );
  // hours not increasing
  const flat = {
    iot: [
      { time: 1, Delta: 10 },
      { time: 1, Delta: 10 }
    ],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 1, Susceptible: 90 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(flat), null);
  const back = {
    iot: [
      { time: 2, Delta: 10 },
      { time: 1, Delta: 10 }
    ],
    states: [
      { time: 2, Susceptible: 90 },
      { time: 1, Susceptible: 90 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(back), null);
  // a missing hour, with series of the same length
  const noHour = {
    iot: [{ Delta: 10 }, { time: 2, Delta: 20 }],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 80 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(noHour), null);
  // hours before the start of the run
  const negative = {
    iot: [
      { time: -24, Delta: 10 },
      { time: -1, Delta: 20 }
    ],
    states: [
      { time: -24, Susceptible: 90 },
      { time: -1, Susceptible: 80 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(negative), null);
  // Hour 0 is where an older run starts, and is fine.
  const fromZero = {
    iot: [
      { time: 0, Delta: 10 },
      { time: 1, Delta: 20 }
    ],
    states: [
      { time: 0, Susceptible: 90 },
      { time: 1, Susceptible: 80 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.deepEqual(readRunOutcome(fromZero)?.times, [0, 1]);
});

test('a point that is not an object is refused, also when the two series have the same length', () => {
  // Replaced in place (not added), so that the lengths still agree and the check on the points is what refuses it.
  const c = chart({ points: 5 });
  for (const bad of [null, 5, 'x', undefined, true]) {
    const inIot = { ...c, iot: c.iot.map((p, i) => (i === 2 ? bad : p)) };
    const inStates = {
      ...c,
      states: c.states.map((p, i) => (i === 2 ? bad : p))
    };
    assert.doesNotThrow(() => readRunOutcome(inIot), `iot ${String(bad)}`);
    assert.equal(readRunOutcome(inIot), null, `iot ${String(bad)}`);
    assert.doesNotThrow(
      () => readRunOutcome(inStates),
      `states ${String(bad)}`
    );
    assert.equal(readRunOutcome(inStates), null, `states ${String(bad)}`);
  }
});

test('a time that is not a finite number is refused even when both series agree on it', () => {
  for (const bad of [
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NaN,
    '1',
    null
  ]) {
    const one = {
      iot: [{ time: bad, Delta: 10 }],
      states: [{ time: bad, Susceptible: 90 }],
      metadata: { initial_infected_count: 10 }
    };
    assert.equal(readRunOutcome(one), null, String(bad));
  }
  // the same series with an ordinary hour is a usable (one point) outcome
  assert.deepEqual(
    pick(
      readRunOutcome({
        iot: [{ time: 1, Delta: 10 }],
        states: [{ time: 1, Susceptible: 90 }],
        metadata: { initial_infected_count: 10 }
      })
    ),
    { population: 100, newInfections: 0 }
  );
});

test('every disease value must be a whole, non-negative number: none is dropped or cancelled out', () => {
  const base = (first) => ({
    iot: [
      { time: 1, ...first },
      { time: 2, Delta: 20 }
    ],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 80 }
    ],
    metadata: { initial_infected_count: 10 }
  });
  assert.deepEqual(pick(readRunOutcome(base({ Delta: 10 }))), {
    population: 100,
    newInfections: 10
  });
  // a string would be left out of the sum (population 90 instead of 100)
  assert.equal(readRunOutcome(base({ Delta: '10' })), null);
  // a fraction, a negative number, a non-number: refused, also when the parts add up to a whole
  assert.equal(readRunOutcome(base({ A: 0.5, B: 9.5 })), null);
  assert.equal(readRunOutcome(base({ A: 12, B: -2 })), null);
  assert.equal(readRunOutcome(base({ Delta: null })), null);
  assert.equal(readRunOutcome(base({ Delta: Number.NaN })), null);
  // two variants are fine
  assert.deepEqual(pick(readRunOutcome(base({ Delta: 6, Omicron: 4 }))), {
    population: 100,
    newInfections: 10
  });
});

test('the cumulative disease total never falls', () => {
  const run = (disease, susceptible) => ({
    iot: disease.map((Delta, i) => ({ time: i + 1, Delta })),
    states: susceptible.map((Susceptible, i) => ({ time: i + 1, Susceptible })),
    metadata: { initial_infected_count: 10 }
  });
  assert.deepEqual(pick(readRunOutcome(run([10, 20, 20], [90, 80, 80]))), {
    population: 100,
    newInfections: 10
  });
  // the total goes back down in the last hour
  assert.equal(readRunOutcome(run([10, 20, 10], [90, 80, 90])), null);
  assert.equal(readRunOutcome(run([10, 20, 15], [90, 80, 80])), null);
});

test('the initial infected must fit in the first count and be distinct people', () => {
  const run = (metadata) => ({
    iot: [
      { time: 1, Delta: 10 },
      { time: 2, Delta: 20 }
    ],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 80 }
    ],
    metadata
  });
  assert.deepEqual(pick(readRunOutcome(run({ initial_infected_count: 10 }))), {
    population: 100,
    newInfections: 10
  });
  // 15 initial infected cannot be inside a first count of 10
  assert.equal(readRunOutcome(run({ initial_infected_count: 15 })), null);
  assert.equal(readRunOutcome(run({ initial_infected_count: 11 })), null);
  // the same person listed twice
  const twice = {
    iot: [
      { time: 1, Delta: 2 },
      { time: 2, Delta: 3 }
    ],
    states: [
      { time: 1, Susceptible: 98 },
      { time: 2, Susceptible: 97 }
    ],
    metadata: { initial_infected_ids: ['p', 'p'] }
  };
  assert.equal(readRunOutcome(twice), null);
});

test('Susceptible must be the people minus the disease total, never below zero (as the chart builder makes it)', () => {
  const run = (disease, susceptible) => ({
    iot: disease.map((Delta, i) => ({ time: i + 1, Delta })),
    states: susceptible.map((Susceptible, i) => ({ time: i + 1, Susceptible })),
    metadata: { initial_infected_count: 10 }
  });
  // the real relation
  assert.deepEqual(pick(readRunOutcome(run([10, 20, 20], [90, 80, 80]))), {
    population: 100,
    newInfections: 10
  });
  // the disease total rises and Susceptible does not: not a chart of this pipeline
  assert.equal(readRunOutcome(run([10, 20], [90, 90])), null);
  // Susceptible falls by more than the disease total rises
  assert.equal(readRunOutcome(run([10, 20], [90, 70])), null);
  // Susceptible goes back up while the disease total stays (people who recover stay in the total)
  assert.equal(readRunOutcome(run([10, 20, 20], [90, 80, 90])), null);
  // With several variants the disease total can add up to more than the people: Susceptible stays at 0.
  const saturated = run([10, 100, 130], [90, 0, 0]);
  assert.deepEqual(pick(readRunOutcome(saturated)), {
    population: 100,
    newInfections: 90
  });
  assert.equal(
    readRunOutcome(saturated).newInfections,
    computeOutcomeStats(saturated).newInfections
  );
  // ... and it cannot leave zero again
  assert.equal(readRunOutcome(run([10, 100, 130], [90, 0, 5])), null);
  // everyone in the disease total from the first hour
  assert.deepEqual(
    pick(
      readRunOutcome({
        iot: [
          { time: 1, Delta: 100 },
          { time: 2, Delta: 100 }
        ],
        states: [
          { time: 1, Susceptible: 0 },
          { time: 2, Susceptible: 0 }
        ],
        metadata: { initial_infected_count: 100 }
      })
    ),
    { population: 100, newInfections: 0 }
  );
});

test('a bad disease value is refused even where the other checks would let it pass', () => {
  // Nobody is infected and nobody gets infected: Susceptible stays 10, every other check is satisfied.
  const clean = (second) => ({
    iot: [
      { time: 1, Delta: 0 },
      { time: 2, ...second }
    ],
    states: [
      { time: 1, Susceptible: 10 },
      { time: 2, Susceptible: 10 }
    ],
    metadata: { initial_infected_count: 0 }
  });
  assert.deepEqual(pick(readRunOutcome(clean({ Delta: 0 }))), {
    population: 10,
    newInfections: 0
  });
  // an extra column holding something that is not a count
  assert.equal(readRunOutcome(clean({ Delta: 0, Extra: 'x' })), null);
  assert.equal(readRunOutcome(clean({ Delta: 0, Extra: null })), null);
  assert.equal(readRunOutcome(clean({ Delta: 0, Extra: 0.5 })), null);
  // a Susceptible that is not a number at the second hour
  const badSusceptible = clean({ Delta: 0 });
  badSusceptible.states[1].Susceptible = '10';
  assert.equal(readRunOutcome(badSusceptible), null);
  badSusceptible.states[1].Susceptible = undefined;
  assert.equal(readRunOutcome(badSusceptible), null);
});

test('a chart whose statistics are not stored yet is told apart from one that is cut short', () => {
  // what the upload route stores first: the metadata alone
  assert.equal(
    looksUnfinished({ metadata: { initial_infected_count: 10 } }),
    true
  );
  assert.equal(looksUnfinished({}), true);
  assert.equal(
    looksUnfinished({ iot: [], states: [], ages: [], sexes: [], metadata: {} }),
    true
  );
  assert.equal(looksUnfinished({ iot: [], metadata: {} }), true);
  // a finished chart
  assert.equal(looksUnfinished(chart()), false);
  // cut short or broken: asking again would not help
  assert.equal(
    looksUnfinished({ iot: [{ time: 1, Delta: 10 }], states: [] }),
    false
  );
  assert.equal(
    looksUnfinished({ iot: [], states: [{ time: 1, Susceptible: 90 }] }),
    false
  );
  assert.equal(looksUnfinished({ iot: 'x', states: [] }), false);
  assert.equal(looksUnfinished({ iot: null, states: null }), false);
  // not a chart at all
  for (const bad of [null, undefined, 'x', 5, []]) {
    assert.equal(looksUnfinished(bad), false, String(bad));
  }
});

test('"All People" is not part of the disease total, and a total that is not a safe number is refused', () => {
  const run = (first, second) => ({
    iot: [
      { time: 1, ...first },
      { time: 2, ...second }
    ],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 80 }
    ],
    metadata: { initial_infected_count: 10 }
  });
  // "All People" would make the population 1,928 + 10 if it were summed
  assert.deepEqual(
    pick(
      readRunOutcome(
        run(
          { Delta: 10, 'All People': 1928 },
          { Delta: 20, 'All People': 1928 }
        )
      )
    ),
    { population: 100, newInfections: 10 }
  );
  // each count is safe, the total is not
  const huge = {
    iot: [
      { time: 1, Delta: 10 },
      { time: 2, A: Number.MAX_SAFE_INTEGER, B: 1 }
    ],
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 0 }
    ],
    metadata: { initial_infected_count: 10 }
  };
  assert.equal(readRunOutcome(huge), null);
  // the population itself is not a safe number
  const hugePopulation = {
    iot: [{ time: 1, Delta: Number.MAX_SAFE_INTEGER }],
    states: [{ time: 1, Susceptible: 1 }],
    metadata: { initial_infected_count: 1 }
  };
  assert.equal(readRunOutcome(hugePopulation), null);
});

test('two runs with a missing sample are still compared, and the movement limit counts the hours the run spans', () => {
  const sparse = (extra = {}) => ({
    iot: [
      { time: 1, Delta: 0 },
      { time: 2, Delta: 0 },
      { time: 4, Delta: 0 }
    ],
    states: [
      { time: 1, Susceptible: 1 },
      { time: 2, Susceptible: 1 },
      { time: 4, Susceptible: 1 }
    ],
    metadata: { initial_infected_count: 0, ...extra }
  });
  // one person, hours 1 to 4: at most 4 person-hours
  assert.equal(
    buildInterventionCost({
      intervention: sparse(meta(4, 0)),
      baseline: sparse()
    }).ok,
    true
  );
  assert.deepEqual(
    buildInterventionCost({
      intervention: sparse(meta(5, 0)),
      baseline: sparse()
    }),
    { ok: false, reason: 'impossible-movement-counts' }
  );
});

test('the first failing check is the one reported, in the order the library states', () => {
  const halfHour = (c) => ({
    ...c,
    iot: c.iot.map((p, i) => ({ ...p, time: (i + 1) / 2 })),
    states: c.states.map((p, i) => ({ ...p, time: (i + 1) / 2 }))
  });
  const reason = (r) => (r.ok ? 'ok' : r.reason);
  // half-hour hours AND another population: the unit is reported before the people
  const otherPeople = chart({
    population: 1000,
    seeded: 10,
    newInfections: 100
  });
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: halfHour(intervention()),
        baseline: halfHour(otherPeople)
      })
    ),
    'unclear-time-step'
  );
  // other hours AND an impossible movement total: the hours are reported first
  const longer = chart({ newInfections: 991, points: 672 });
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: withRedirects(chart(), 1928 * 168 + 1, 0),
        baseline: longer
      })
    ),
    'different-lengths'
  );
});

test('a sparse list is refused, not thrown on', () => {
  // A real hole (an array slot that was never set), made without the literal syntax that the linter rejects.
  const iot = new Array(2);
  iot[1] = { time: 2, Delta: 20 };
  const states = [
    { time: 1, Susceptible: 90 },
    { time: 2, Susceptible: 80 }
  ];
  const hole = { iot, states, metadata: { initial_infected_count: 10 } };
  assert.doesNotThrow(() => readRunOutcome(hole));
  assert.equal(readRunOutcome(hole), null);
  // the same in the states list
  const holeInStates = {
    iot: [
      { time: 1, Delta: 10 },
      { time: 2, Delta: 20 }
    ],
    states: Object.assign(new Array(2), { 1: states[1] }),
    metadata: { initial_infected_count: 10 }
  };
  assert.doesNotThrow(() => readRunOutcome(holeInStates));
  assert.equal(readRunOutcome(holeInStates), null);
});

test('counts that are not whole numbers are refused', () => {
  const c = chart();
  const half = {
    ...c,
    states: [...c.states.slice(0, -1), { time: 168, Susceptible: 1106.5 }]
  };
  assert.equal(readRunOutcome(half), null);
  const huge = { ...c, iot: [{ time: 1, Delta: 1e308 }, ...c.iot.slice(1)] };
  assert.equal(readRunOutcome(huge), null);
  const noOne = chart({ population: 0, seeded: 0, newInfections: 0 });
  assert.equal(readRunOutcome(noOne), null);
  // Susceptible that grows by a fraction: an increasing, non-integer final count is not clamped into a zero
  const c2 = chart({
    population: 100,
    seeded: 10,
    newInfections: 0,
    points: 2
  });
  const grew = {
    ...c2,
    states: [
      { time: 1, Susceptible: 90 },
      { time: 2, Susceptible: 90.5 }
    ]
  };
  assert.equal(readRunOutcome(grew), null);
});

test('the cost puts the two counts next to the infections averted', () => {
  const result = buildInterventionCost({
    intervention: intervention(),
    baseline: baseline()
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.cost, {
    lockdownHours: 17304,
    selfIsolationHours: 0,
    residents: 1928,
    baselineNew: 991,
    interventionNew: 811,
    averted: 180
  });
});

test('an intervention run with MORE infections gives a negative number', () => {
  const result = buildInterventionCost({
    intervention: withRedirects(chart({ newInfections: 1000 })),
    baseline: baseline()
  });
  assert.equal(result.ok, true);
  assert.equal(result.cost.averted, -9);
});

test('a run without lockdown or self-isolation has no cost to show', () => {
  assert.deepEqual(
    buildInterventionCost({ intervention: chart(), baseline: baseline() }),
    {
      ok: false,
      reason: 'no-movement-interventions'
    }
  );
  for (const bad of [null, undefined, 'x', {}]) {
    assert.deepEqual(
      buildInterventionCost({ intervention: bad, baseline: baseline() }),
      {
        ok: false,
        reason: 'no-movement-interventions'
      }
    );
  }
});

test('counts are not shown as hours when the step is not one hour', () => {
  const halfHour = (c) => ({
    ...c,
    iot: c.iot.map((p, i) => ({ ...p, time: (i + 1) / 2 })),
    states: c.states.map((p, i) => ({ ...p, time: (i + 1) / 2 }))
  });
  assert.deepEqual(
    buildInterventionCost({
      intervention: halfHour(intervention()),
      baseline: halfHour(baseline())
    }),
    {
      ok: false,
      reason: 'unclear-time-step'
    }
  );
  // an empty series says nothing about the step: that is missing data
  const noPoints = { ...intervention(), iot: [] };
  assert.deepEqual(
    buildInterventionCost({ intervention: noPoints, baseline: baseline() }),
    {
      ok: false,
      reason: 'no-outcome-data'
    }
  );
});

test('a baseline without outcome data gives no comparison, not "811 more"', () => {
  const missing = { iot: [], states: [], metadata: {} };
  assert.deepEqual(
    buildInterventionCost({ intervention: intervention(), baseline: missing }),
    {
      ok: false,
      reason: 'no-outcome-data'
    }
  );
  for (const bad of [null, undefined, {}, 'x']) {
    assert.deepEqual(
      buildInterventionCost({ intervention: intervention(), baseline: bad }),
      {
        ok: false,
        reason: 'no-outcome-data'
      }
    );
  }
});

test('an intervention run without outcome data gives no comparison either', () => {
  const noStates = intervention();
  noStates.states = [];
  assert.deepEqual(
    buildInterventionCost({ intervention: noStates, baseline: baseline() }),
    {
      ok: false,
      reason: 'no-outcome-data'
    }
  );
});

test('two runs over different numbers of people are not a comparison', () => {
  const small = chart({ population: 1000, seeded: 10, newInfections: 400 });
  assert.deepEqual(
    buildInterventionCost({ intervention: intervention(), baseline: small }),
    {
      ok: false,
      reason: 'different-populations'
    }
  );
});

test('a series that is not a list, or has a point that is not an object, gives no comparison', () => {
  for (const iot of [
    undefined,
    null,
    'x',
    5,
    {},
    [1, 2, 3],
    [null],
    [{ time: 1, Delta: 10 }, null]
  ]) {
    assert.deepEqual(
      buildInterventionCost({
        intervention: { ...intervention(), iot },
        baseline: baseline()
      }),
      {
        ok: false,
        reason: 'no-outcome-data'
      },
      JSON.stringify(iot)
    );
  }
});

test('a baseline cut short, or without seed information, gives no comparison', () => {
  const truncated = { ...baseline(), states: baseline().states.slice(0, 5) };
  assert.deepEqual(
    buildInterventionCost({
      intervention: intervention(),
      baseline: truncated
    }),
    {
      ok: false,
      reason: 'no-outcome-data'
    }
  );
  const noSeed = { ...baseline(), metadata: {} };
  assert.deepEqual(
    buildInterventionCost({ intervention: intervention(), baseline: noSeed }),
    {
      ok: false,
      reason: 'no-outcome-data'
    }
  );
});

test('two runs over the same people but not the same hours are not a comparison', () => {
  // 168 hours against 672 hours: same zone size, another length
  const longer = chart({ newInfections: 991, points: 672 });
  assert.deepEqual(
    buildInterventionCost({ intervention: intervention(), baseline: longer }),
    {
      ok: false,
      reason: 'different-lengths'
    }
  );
  // the same number of points, but at other hours
  const shifted = chart({ newInfections: 991 });
  shifted.iot = shifted.iot.map((p) => ({ ...p, time: p.time + 1 }));
  shifted.states = shifted.states.map((p) => ({ ...p, time: p.time + 1 }));
  assert.deepEqual(
    buildInterventionCost({ intervention: intervention(), baseline: shifted }),
    {
      ok: false,
      reason: 'different-lengths'
    }
  );
});

test('kept-home hours cannot exceed the people times the hours of the run', () => {
  const people = 1928;
  const limit = people * 168;
  const at = (lockdown, selfiso) =>
    buildInterventionCost({
      intervention: withRedirects(
        chart({ newInfections: 811 }),
        lockdown,
        selfiso
      ),
      baseline: baseline()
    });
  assert.equal(at(limit, 0).ok, true);
  assert.equal(at(0, limit).ok, true);
  assert.equal(at(limit + 1, 0).ok, false);
  assert.deepEqual(at(limit + 1, 0), {
    ok: false,
    reason: 'impossible-movement-counts'
  });
  // each below the limit, together above it (the two reasons exclude each other within a person-hour)
  assert.deepEqual(at(limit - 10, 11), {
    ok: false,
    reason: 'impossible-movement-counts'
  });
  assert.equal(at(limit - 10, 10).ok, true);
});

test('when several things are wrong, the first of these is reported: movement field, outcome data, unit, people, hours, movement total', () => {
  const halfHour = (c) => ({
    ...c,
    iot: c.iot.map((p, i) => ({ ...p, time: (i + 1) / 2 })),
    states: c.states.map((p, i) => ({ ...p, time: (i + 1) / 2 }))
  });
  const empty = { iot: [], states: [], metadata: {} };
  const reason = (r) => (r.ok ? 'ok' : r.reason);
  // no movement field, and everything else wrong too
  assert.equal(
    reason(buildInterventionCost({ intervention: chart(), baseline: empty })),
    'no-movement-interventions'
  );
  // a valid half-hour intervention against an empty baseline: the data, not the unit
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: halfHour(intervention()),
        baseline: empty
      })
    ),
    'no-outcome-data'
  );
  // both fine but half-hour: the unit
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: halfHour(intervention()),
        baseline: halfHour(baseline())
      })
    ),
    'unclear-time-step'
  );
  // other people AND other hours: the people
  const other = chart({
    population: 1000,
    seeded: 10,
    newInfections: 100,
    points: 672
  });
  assert.equal(
    reason(
      buildInterventionCost({ intervention: intervention(), baseline: other })
    ),
    'different-populations'
  );
  // other hours only
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: intervention(),
        baseline: chart({ newInfections: 991, points: 672 })
      })
    ),
    'different-lengths'
  );
  // everything fine except the movement total
  assert.equal(
    reason(
      buildInterventionCost({
        intervention: withRedirects(chart(), 1928 * 168 + 1, 0),
        baseline: baseline()
      })
    ),
    'impossible-movement-counts'
  );
});

test('zero new infections are real numbers, not missing ones', () => {
  // A lockdown that stops the outbreak at once, and a baseline that never took off.
  const stopped = buildInterventionCost({
    intervention: withRedirects(chart({ newInfections: 0 })),
    baseline: baseline()
  });
  assert.equal(stopped.ok, true);
  assert.equal(stopped.cost.averted, 991);
  const both = buildInterventionCost({
    intervention: withRedirects(chart({ newInfections: 0 })),
    baseline: chart({ newInfections: 0 })
  });
  assert.equal(both.ok, true);
  assert.equal(both.cost.averted, 0);
});

test('a single resident is a usable number of residents', () => {
  const one = (n) =>
    chart({
      population: 1,
      seeded: 0,
      newInfections: n,
      metadata: { initial_infected_count: 0 }
    });
  const result = buildInterventionCost({
    intervention: withRedirects(one(0), 5, 0),
    baseline: one(1)
  });
  assert.equal(result.ok, true);
  assert.equal(result.cost.residents, 1);
  assert.equal(formatHoursPerResident(5, 1), '5');
});

test('counts are written the same way in every locale', () => {
  assert.equal(formatCount(17304), '17,304');
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(98709.4), '98,709');
  assert.equal(formatCount(1234567), '1,234,567');
});

test('one person-hour is singular', () => {
  assert.equal(formatPersonHours(0), '0 person-hours');
  assert.equal(formatPersonHours(1), '1 person-hour');
  assert.equal(formatPersonHours(1.4), '1 person-hour');
  assert.equal(formatPersonHours(17304), '17,304 person-hours');
});

test('hours per resident: one decimal below ten hours, none from ten up', () => {
  assert.equal(formatHoursPerResident(17304, 1928), '9');
  assert.equal(formatHoursPerResident(98709, 1928), '51');
  assert.equal(formatHoursPerResident(2132, 1928), '1.1');
  assert.equal(formatHoursPerResident(19280, 1928), '10');
  assert.equal(formatHoursPerResident(1928, 1928), '1');
  assert.equal(formatHoursPerResident(100, 1928), '0.1');
  assert.equal(formatHoursPerResident(0, 1928), '0');
  // Below half of a tenth of an hour each.
  assert.equal(formatHoursPerResident(10, 1928), 'less than 0.1');
  // Rounds up into the next band without showing "10.0".
  assert.equal(formatHoursPerResident(19200, 1928), '10');
  assert.equal(formatHoursPerResident(1000000, 1928), '519');
});

test('the one-decimal and whole-hour bands meet at ten hours', () => {
  assert.equal(formatHoursPerResident(18316, 1928), '9.5');
  assert.equal(formatHoursPerResident(20244, 1928), '11');
  assert.equal(formatHoursPerResident(19280, 1928), '10');
});

test('hours per resident need a usable number of residents', () => {
  assert.equal(formatHoursPerResident(100, null), null);
  assert.equal(formatHoursPerResident(100, 0), null);
  assert.equal(formatHoursPerResident(100, -3), null);
  assert.equal(formatHoursPerResident(Number.NaN, 1928), null);
  assert.equal(formatHoursPerResident(100, Number.NaN), null);
});

test('the per-resident phrase says nothing when nobody was kept home', () => {
  assert.equal(
    describeHoursPerResident(17304, 1928),
    'about 9 hours per resident'
  );
  assert.equal(
    describeHoursPerResident(1928, 1928),
    'about 1 hour per resident'
  );
  assert.equal(describeHoursPerResident(0, 1928), null);
  assert.equal(describeHoursPerResident(17304, null), null);
});

test('very small per-resident hours are worded without "about"', () => {
  assert.equal(
    describeHoursPerResident(1, 1928),
    'less than 0.1 hours per resident'
  );
  assert.equal(
    describeHoursPerResident(10, 1928),
    'less than 0.1 hours per resident'
  );
  assert.equal(
    describeHoursPerResident(100, 1928),
    'about 0.1 hours per resident'
  );
});

test('infections are described as fewer, more or no difference', () => {
  assert.equal(describeAverted(180), '180 fewer');
  assert.equal(describeAverted(1), '1 fewer');
  assert.equal(describeAverted(-9), '9 more');
  assert.equal(describeAverted(0), 'no difference');
  assert.equal(describeAverted(1234), '1,234 fewer');
  // Rounds to zero.
  assert.equal(describeAverted(0.4), 'no difference');
  assert.equal(describeAverted(-0.4), 'no difference');
  assert.equal(describeAverted(Number.NaN), '—');
  assert.equal(describeAverted(Number.POSITIVE_INFINITY), '—');
});

test('the fixed sentences say what is and is not counted, and claim no cause', () => {
  assert.match(PERSON_HOUR_EXPLANATION, /person-hour/);
  assert.match(COST_SCOPE_NOTE, /lockdown and self-isolation/);
  assert.match(COST_SCOPE_NOTE, /Masks and vaccines/);
  assert.match(COST_SCOPE_NOTE, /one run of each scenario/);
  // It is true whichever way the difference goes: no "prevent", no "averted".
  assert.doesNotMatch(COST_SCOPE_NOTE, /prevent|averted|saved/i);
  // Plain wording: no engine terms.
  assert.doesNotMatch(
    COST_SCOPE_NOTE + PERSON_HOUR_EXPLANATION,
    /redirect|timestep|metadata/i
  );
});
