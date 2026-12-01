import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  MAX_POINTS,
  MAX_RUN_LINES,
  PLOT,
  bandPath,
  buildGroupCurves,
  compactCount,
  curveAxisTop,
  curvePath,
  dayTicks,
  largestValue,
  linePath,
  longestHours,
  envelopeIndexes,
  referenceGroup,
  showsBand,
  showsRunLines,
  xOf,
  yOf,
  yTicks
} = await import('./scenario-curves.ts');
const { groupRuns, summarizeRun } = await import('./scenario-runs.ts');

const NEUTRAL = { time: 0, mask: 0, vaccine: 0, selfiso: 0, lockdown: 0, capacity: 1 };

function chart({ population, totals, recovered, seeded = 1 }) {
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
    metadata: { initial_infected_count: seeded, interventions: [NEUTRAL] }
  };
}

// A run summary with curves, as groupRuns and buildGroupCurves read it.
function run(simId, newCurve, over = {}) {
  const times = newCurve.map((_, i) => i + 1);
  return {
    simId,
    name: '',
    createdAt: null,
    population: 1000,
    seeded: 1,
    lengthHours: times[times.length - 1],
    newInfections: newCurve[newCurve.length - 1],
    times,
    newCurve,
    activeCurve: newCurve.map((v) => v + 1),
    peakHour: 1,
    peakInfected: 1,
    peakNotReached: false,
    outcome: 'spread',
    steps: [],
    settingsKey: '',
    closedIds: [],
    virus: 'COVID-19 Delta',
    dmpMode: 'auto',
    ...over
  };
}
const MASK = [{ time: 12, text: 'Mask 40%' }];
const groupOf = (runs) => groupRuns(runs)[0];

// ------------------------------------------------- the curves of a summarized run

test('a summarized run carries its curves, one value per plotted hour', () => {
  const totals = Array.from({ length: 72 }, (_, i) => 1 + 5 * i); // 1, 6 ... 356
  const result = summarizeRun(
    { simId: 1, name: '', createdAt: null },
    chart({ population: 1000, totals })
  );
  assert.equal(result.ok, true);
  const s = result.summary;
  assert.equal(s.times.length, 72);
  assert.equal(s.newCurve.length, 72);
  assert.equal(s.activeCurve.length, 72);
  // New infections so far: the total minus the one person infected at the start.
  assert.deepEqual(s.newCurve.slice(0, 3), [0, 5, 10]);
  assert.equal(s.newCurve[71], s.newInfections);
  assert.equal(s.newCurve[71], 355);
  // Infected at once: nobody has recovered here, so it is the total.
  assert.deepEqual(s.activeCurve.slice(0, 3), [1, 6, 11]);
  // New infections only ever go up.
  for (let i = 1; i < s.newCurve.length; i += 1) {
    assert.ok(s.newCurve[i] >= s.newCurve[i - 1]);
  }
});

test('infected at once falls when people recover, new infections do not', () => {
  const totals = Array.from({ length: 40 }, (_, i) => Math.min(i + 1, 20));
  const recovered = totals.map((_, i) => (i >= 20 ? Math.min(i - 19, 20) : 0));
  const s = summarizeRun(
    { simId: 1, name: '', createdAt: null },
    chart({ population: 500, totals, recovered })
  ).summary;
  assert.equal(Math.max(...s.activeCurve), 20);
  assert.ok(s.activeCurve[39] < 20);
  assert.equal(s.newCurve[39], 19);
});

// ------------------------------------------------------------------ the band

test('a setting\'s band is the lowest, the middle and the highest run at each hour', () => {
  const group = groupOf([run(1, [0, 1, 5]), run(2, [0, 3, 6]), run(3, [0, 9, 7])]);
  const c = buildGroupCurves(group, 'new');
  assert.deepEqual(c.times, [1, 2, 3]);
  assert.deepEqual(c.min, [0, 1, 5]);
  assert.deepEqual(c.max, [0, 9, 7]);
  assert.deepEqual(c.median, [0, 3, 6]);
  assert.equal(c.runs.length, 3);
  assert.deepEqual(
    c.runs.map((r) => r.simId).sort(),
    [1, 2, 3]
  );
});

test('the middle of an even number of runs is the mean of the two middle ones', () => {
  const group = groupOf([run(1, [0, 2]), run(2, [0, 4]), run(3, [0, 6]), run(4, [0, 10])]);
  assert.deepEqual(buildGroupCurves(group, 'new').median, [0, 5]);
});

test('the other metric reads the other curve', () => {
  const group = groupOf([run(1, [0, 2]), run(2, [0, 4]), run(3, [0, 6])]);
  assert.deepEqual(buildGroupCurves(group, 'active').median, [1, 5]);
});

test('curves that cannot be drawn together are not drawn', () => {
  const a = run(1, [0, 1, 2]);
  const otherHours = { ...run(2, [0, 1, 2]), times: [1, 2, 4] };
  assert.equal(buildGroupCurves(groupOf([a, otherHours]), 'new'), null);
  const short = { ...run(3, [0, 1, 2]), newCurve: [0, 1] };
  assert.equal(buildGroupCurves(groupOf([a, short]), 'new'), null);
  const nan = { ...run(4, [0, 1, 2]), newCurve: [0, NaN, 2] };
  assert.equal(buildGroupCurves(groupOf([a, nan]), 'new'), null);
  // The metric that is fine still draws.
  assert.notEqual(buildGroupCurves(groupOf([a, nan]), 'active'), null);
  const empty = { ...run(5, []), times: [], newCurve: [], activeCurve: [] };
  assert.equal(buildGroupCurves(groupOf([empty]), 'new'), null);
});

// ------------------------------------------------------------------ reference

test('the reference is the no-intervention setting with three or more runs', () => {
  const base = [run(1, [0, 5]), run(2, [0, 6]), run(3, [0, 7])];
  const mask = run(4, [0, 1], { steps: MASK, settingsKey: 'm' });
  const groups = groupRuns([...base, mask]);
  const maskGroup = groups.find((g) => g.steps.length > 0);
  const baseGroup = groups.find((g) => g.steps.length === 0);
  assert.equal(referenceGroup(groups, maskGroup), baseGroup);
  // Not against itself.
  assert.equal(referenceGroup(groups, baseGroup), null);
});

test('no reference with fewer than three runs, or for a different setup', () => {
  const two = groupRuns([run(1, [0, 5]), run(2, [0, 6]), run(4, [0, 1], { steps: MASK, settingsKey: 'm' })]);
  assert.equal(referenceGroup(two, two.find((g) => g.steps.length > 0)), null);
  const base = [run(1, [0, 5]), run(2, [0, 6]), run(3, [0, 7])];
  for (const over of [
    { seeded: 2 },
    { population: 2000 },
    { virus: 'COVID-19 Omicron' },
    { dmpMode: 'off' }
  ]) {
    const groups = groupRuns([...base, run(9, [0, 1], { steps: MASK, settingsKey: 'm', ...over })]);
    assert.equal(referenceGroup(groups, groups.find((g) => g.steps.length > 0)), null, JSON.stringify(over));
  }
  // Runs that closed places are not "no intervention".
  const closed = groupRuns([
    run(1, [0, 5], { closedIds: ['1'] }),
    run(2, [0, 6], { closedIds: ['1'] }),
    run(3, [0, 7], { closedIds: ['1'] }),
    run(4, [0, 1], { steps: MASK, settingsKey: 'm' })
  ]);
  assert.equal(referenceGroup(closed, closed.find((g) => g.steps.length > 0)), null);
  // A different length is a different run.
  const longer = groupRuns([...base, { ...run(9, [0, 1, 2], { steps: MASK, settingsKey: 'm' }) }]);
  assert.equal(referenceGroup(longer, longer.find((g) => g.steps.length > 0)), null);
});

// ------------------------------------------------------------------- geometry

const inner = { w: PLOT.width - PLOT.left - PLOT.right, h: PLOT.height - PLOT.top - PLOT.bottom };

test('hours are placed left to right and counts bottom to top, inside the plot', () => {
  assert.equal(xOf(0, 720), PLOT.left);
  assert.equal(xOf(720, 720), PLOT.width - PLOT.right);
  assert.equal(xOf(360, 720), PLOT.left + inner.w / 2);
  assert.equal(xOf(-5, 720), PLOT.left);
  assert.equal(xOf(9999, 720), PLOT.width - PLOT.right);
  assert.equal(xOf(5, 0), PLOT.left);
  assert.equal(xOf(NaN, 720), PLOT.left);
  assert.equal(yOf(0, 1000), PLOT.height - PLOT.bottom);
  assert.equal(yOf(1000, 1000), PLOT.top);
  assert.equal(yOf(500, 1000), PLOT.top + inner.h / 2);
  assert.equal(yOf(-1, 1000), PLOT.height - PLOT.bottom);
  assert.equal(yOf(99999, 1000), PLOT.top);
  assert.equal(yOf(5, 0), PLOT.height - PLOT.bottom);
  assert.equal(yOf(NaN, 1000), PLOT.height - PLOT.bottom);
});

test('the axis has a mark at zero, half and the top', () => {
  assert.deepEqual(yTicks(20000), [0, 10000, 20000]);
  assert.equal(curveAxisTop(17754), 20000);
  assert.equal(curveAxisTop(0), 10);
});

test('the time axis has about six marks, on whole days', () => {
  assert.deepEqual(dayTicks(720), [0, 120, 240, 360, 480, 600, 720]);
  assert.deepEqual(dayTicks(168), [0, 48, 96, 144]);
  assert.deepEqual(dayTicks(84), [0, 24, 48, 72]);
  assert.deepEqual(dayTicks(24), [0, 24]);
  assert.deepEqual(dayTicks(0), [0]);
  assert.deepEqual(dayTicks(NaN), [0]);
  for (const hours of [24, 72, 168, 336, 720, 2160, 8760]) {
    const marks = dayTicks(hours);
    assert.ok(marks.length <= 8, `${hours}: ${marks.length}`);
    assert.equal(marks[0], 0);
    assert.ok(marks.every((h) => h % 24 === 0 && h <= hours));
  }
});

test('a long curve is drawn with at most the allowed points, keeping both ends', () => {
  assert.deepEqual(envelopeIndexes([5, 6, 7]), [0, 1, 2]);
  assert.deepEqual(envelopeIndexes([1]), [0]);
  assert.deepEqual(envelopeIndexes([]), []);
  const long = envelopeIndexes(Array.from({ length: 720 }, (_, i) => i));
  assert.ok(long.length <= MAX_POINTS);
  assert.equal(long[0], 0);
  assert.equal(long[long.length - 1], 719);
  for (let i = 1; i < long.length; i += 1) assert.ok(long[i] > long[i - 1]);
  // Thinned curves keep their density: about the allowed number of points.
  assert.ok(long.length >= MAX_POINTS - 10, `${long.length}`);
  // Too small an allowance to thin by stretches: the curve is drawn whole.
  assert.deepEqual(envelopeIndexes([1, 2, 3, 4, 5, 6], 3), [0, 1, 2, 3, 4, 5]);
  // A curve of exactly the allowed length is drawn whole.
  const whole = Array.from({ length: MAX_POINTS }, (_, i) => i);
  assert.deepEqual(envelopeIndexes(whole), whole);
});

test('a one-hour peak is never dropped when a long curve is thinned', () => {
  // The review's example: 161 hourly points, one peak of 100 at index 80.
  const spike = Array.from({ length: 161 }, (_, i) => (i === 80 ? 100 : 1));
  assert.ok(envelopeIndexes(spike).includes(80));
  // And a single dip.
  const dip = Array.from({ length: 721 }, (_, i) => (i === 333 ? -50 : 20));
  assert.ok(envelopeIndexes(dip).includes(333));
  // Through the whole path: the peak is on the drawn line.
  const times = spike.map((_, i) => i);
  const d = curvePath(times, spike, envelopeIndexes(spike), 160, 100);
  assert.ok(d.includes(` ${yOf(100, 100)}`), d.slice(0, 60));
});

test('the highest and the lowest point of any curve are always drawn (200 random curves)', () => {
  const next = rng(31337);
  for (let round = 0; round < 200; round += 1) {
    const length = 1 + Math.floor(next() * 900);
    const values = Array.from({ length }, () => Math.floor(next() ** 3 * 1000));
    const indexes = envelopeIndexes(values);
    assert.ok(indexes.length <= Math.max(MAX_POINTS, length > MAX_POINTS ? 0 : length));
    assert.equal(indexes[0], 0);
    assert.equal(indexes[indexes.length - 1], length - 1);
    const drawn = indexes.map((i) => values[i]);
    assert.equal(Math.max(...drawn), Math.max(...values));
    assert.equal(Math.min(...drawn), Math.min(...values));
    for (let i = 1; i < indexes.length; i += 1) assert.ok(indexes[i] > indexes[i - 1]);
  }
});

test('paths are written in SVG', () => {
  assert.equal(linePath([[1, 2], [7.26, 4]]), 'M1 2 L7.3 4');
  assert.equal(linePath([]), '');
  // One point is drawn as a line of no length, which a round cap shows as a dot.
  assert.equal(linePath([[5, 6]]), 'M5 6 L5 6');
  const one = curvePath([1], [9], [0], 1, 10);
  assert.ok(one.startsWith('M') && one.includes(' L'));
  const d = curvePath([0, 1, 3], [0, 5, 10], [0, 1, 2], 3, 10);
  assert.ok(d.startsWith(`M${PLOT.left} ${PLOT.height - PLOT.bottom}`));
  assert.ok(d.endsWith(`${PLOT.width - PLOT.right} ${PLOT.top}`));
  assert.ok(!d.includes('NaN'));
});

test('a band goes along the lower curve and back along the upper, and closes', () => {
  const d = bandPath([1, 2], [0, 1], [2, 5], [0, 1], [0, 1], 2, 10);
  const points = d.replace(' Z', '').split(' L').map((p) => p.replace('M', ''));
  assert.equal(points.length, 4);
  assert.ok(d.endsWith(' Z'));
  const [x0, y0] = points[0].split(' ').map(Number);
  const [x3, y3] = points[3].split(' ').map(Number);
  // Starts at the lower curve's first hour, ends at the upper curve's first hour (above it).
  assert.equal(x0, x3);
  assert.ok(y3 < y0);
  assert.equal(bandPath([], [], [], [], [], 1, 10), '');
  assert.equal(bandPath([1, 2], [0, 1], [2, 5], [0, 1], [], 2, 10), '');
  assert.equal(bandPath([1, 2], [0, 1], [2, 5], [], [0, 1], 2, 10), '');
  // The two edges may be drawn at different points of the curve.
  const different = bandPath([1, 2, 3], [0, 0, 0], [5, 9, 5], [0, 2], [0, 1, 2], 3, 10);
  assert.equal(different.replace(' Z', '').split(' L').length, 5);
});

test('counts on an axis are short', () => {
  assert.equal(compactCount(0), '0');
  assert.equal(compactCount(950), '950');
  assert.equal(compactCount(999), '999');
  assert.equal(compactCount(1000), '1k');
  assert.equal(compactCount(1200), '1.2k');
  assert.equal(compactCount(10000), '10k');
  assert.equal(compactCount(17754), '17.8k');
  assert.equal(compactCount(2000000), '2M');
  assert.equal(compactCount(NaN), '');
});

test('shared axes and what a setting shows', () => {
  const small = buildGroupCurves(groupOf([run(1, [0, 2]), run(2, [0, 3])]), 'new');
  const big = buildGroupCurves(groupOf([run(1, [0, 7]), run(2, [0, 9])]), 'new');
  assert.equal(largestValue([small, big, null]), 9);
  assert.equal(largestValue([]), 0);
  assert.equal(largestValue([null]), 0);
  assert.equal(longestHours(groupRuns([run(1, [0, 1]), run(2, [0, 1, 2, 3], { steps: MASK, settingsKey: 'm' })])), 4);
  assert.equal(longestHours([]), 0);
  const many = (n) => groupOf(Array.from({ length: n }, (_, i) => run(i + 1, [0, i])));
  assert.equal(showsRunLines(many(MAX_RUN_LINES)), true);
  assert.equal(showsRunLines(many(MAX_RUN_LINES + 1)), false);
  assert.equal(showsBand(many(2)), false);
  assert.equal(showsBand(many(3)), true);
});

// ---------------------------------------------------------- random (seeded)

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test('the band always holds the runs and the median sits between (200 random groups)', () => {
  const next = rng(424242);
  for (let round = 0; round < 200; round += 1) {
    const length = 2 + Math.floor(next() * 50);
    const count = 1 + Math.floor(next() * 20);
    const runs = Array.from({ length: count }, (_, k) => {
      let total = 0;
      const curve = Array.from({ length }, () => {
        total += Math.floor(next() * 40);
        return total;
      });
      return run(k + 1, curve);
    });
    const group = groupOf(runs);
    const c = buildGroupCurves(group, 'new');
    assert.notEqual(c, null);
    for (let i = 0; i < length; i += 1) {
      assert.ok(c.min[i] <= c.median[i] && c.median[i] <= c.max[i]);
      for (const r of c.runs) {
        assert.ok(c.min[i] <= r.values[i] && r.values[i] <= c.max[i]);
      }
    }
    const top = curveAxisTop(largestValue([c]));
    const d = bandPath(c.times, c.min, c.max, envelopeIndexes(c.min), envelopeIndexes(c.max), length, top);
    assert.ok(!d.includes('NaN') && d.endsWith(' Z'));
    assert.ok(!curvePath(c.times, c.median, envelopeIndexes(c.median), length, top).includes('NaN'));
  }
});

test('a setting with an intervention is never the reference, however many runs it has', () => {
  const masked = [
    run(1, [0, 5], { steps: MASK, settingsKey: 'm' }),
    run(2, [0, 6], { steps: MASK, settingsKey: 'm' }),
    run(3, [0, 7], { steps: MASK, settingsKey: 'm' })
  ];
  const other = run(9, [0, 1], { steps: [{ time: 48, text: 'Lockdown 50%' }], settingsKey: 'l' });
  const groups = groupRuns([...masked, other]);
  assert.equal(referenceGroup(groups, groups.find((g) => g.n === 1)), null);
});

// ------------------------------------ the second review's findings, one test each

test('a peak early in a long curve is drawn (720 hours, one hour of 100 at hour 3)', () => {
  const values = Array.from({ length: 720 }, (_, i) => (i === 2 ? 100 : 1));
  assert.ok(envelopeIndexes(values).includes(2));
});

test('with several variants, infected at once never passes the people simulated', () => {
  // One infected person at the start and nine susceptible; two variants record
  // 7 and 6, which add up to 13 people in a zone of 10.
  const multi = {
    iot: [
      { time: 1, Delta: 1 },
      { time: 2, Delta: 7, Omicron: 6 }
    ],
    states: [
      { time: 1, Susceptible: 9, Recovered: 0, Removed: 0 },
      { time: 2, Susceptible: 0, Recovered: 0, Removed: 0 }
    ],
    ages: [],
    sexes: [],
    metadata: { initial_infected_count: 1, interventions: [NEUTRAL] }
  };
  const result = summarizeRun({ simId: 1, name: '', createdAt: null }, multi);
  assert.equal(result.ok, true);
  const s = result.summary;
  assert.equal(s.population, 10);
  assert.deepEqual(s.activeCurve, [1, 10]);
  assert.equal(s.peakInfected, 10);
  assert.deepEqual(s.newCurve, [0, 9]);
  for (const v of s.activeCurve) assert.ok(v <= s.population);
});

test('the day marks stay few and inside the run, for short and very long runs', () => {
  assert.ok(dayTicks(20 * 365 * 24).length <= 8);
  assert.ok(dayTicks(20 * 365 * 24).length >= 4);
  assert.ok(dayTicks(100 * 365 * 24).length <= 8);
  assert.deepEqual(dayTicks(24 - 5e-10), [0]);
  assert.deepEqual(dayTicks(24 + 5e-10), [0, 24]);
  for (const hours of [24 - 5e-10, 100, 1000.5, 8760, 20 * 365 * 24]) {
    const marks = dayTicks(hours);
    assert.ok(marks.every((h) => h <= hours), `${hours}`);
    assert.ok(marks.length <= 8, `${hours}`);
  }
});

test('the median is taken at every hour, not from the run with the middle final result', () => {
  const group = groupOf([run(1, [0, 1, 10]), run(2, [0, 5, 6]), run(3, [0, 4, 12])]);
  // Final results 10, 6, 12: the middle run is run 1, whose hour 2 is 1; the
  // middle of 1, 5 and 4 at hour 2 is 4.
  assert.deepEqual(buildGroupCurves(group, 'new').median, [0, 4, 10]);
});
