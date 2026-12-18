import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  MAX_GROUP_SERIES,
  REST_LABEL,
  chooseSeries,
  dayShares,
  rankRows,
  stackSeries,
  summarizeSettings
} = await import('./category-incidence.ts');
const categoryModule = await import('./category-incidence.ts');
const { PLACE_GROUPS, placeGroupOf } = await import('./place-groups.ts');

const RESTAURANT = 'Restaurants and Other Eating Places';
const SCHOOL = 'Elementary and Secondary Schools';
const DOCTOR = 'Offices of Physicians';
const GROCERY = 'Grocery Stores';

// A DailyIncidence as the by-day loader returns it: one entry per day column,
// with the counts of the places that had infections that day.
const daily = (days, hasHome = true) => ({
  columns: days.map((_, index) => ({ index })),
  days: days.map(({ home, places }) => ({
    home: hasHome ? home : null,
    places
  })),
  hasHome
});
const place = (id, category, label = `Place ${id}`) => ({
  id,
  label,
  category
});

const catalog = [
  place('a', RESTAURANT, 'Pizza'),
  place('b', RESTAURANT, 'Diner'),
  place('c', SCHOOL, 'Lincoln High'),
  place('d', DOCTOR, 'Clinic'),
  place('e', GROCERY, 'Market')
];
const threeDays = daily([
  { home: 4, places: { a: 2, c: 5 } },
  { home: 1, places: { a: 1, b: 3, d: 2 } },
  { home: 0, places: {} }
]);

const byKey = (summary) =>
  Object.fromEntries(summary.rows.map((row) => [row.key, row]));

test('summarizeSettings adds the days up per group, with sizes and the biggest place', () => {
  const summary = summarizeSettings(threeDays, catalog);
  assert.equal(summary.days, 3);
  assert.equal(summary.hasHome, true);
  // 5 at home, 6 + 5 + 2 + 0 in places.
  assert.equal(summary.total, 18);
  // Home first, then the groups that have places in the order of the table.
  assert.deepEqual(
    summary.rows.map((row) => row.key),
    ['home', 'schools', 'health', 'food', 'retail']
  );
  const rows = byKey(summary);
  assert.deepEqual(rows.home.perDay, [4, 1, 0]);
  assert.equal(rows.home.total, 5);
  assert.equal(rows.home.places, 0);
  assert.equal(rows.home.perPlace, null);
  assert.equal(rows.home.biggest, null);

  assert.deepEqual(rows.food.perDay, [2, 4, 0]);
  assert.equal(rows.food.total, 6);
  assert.equal(rows.food.places, 2);
  assert.equal(rows.food.perPlace, 3);
  // Pizza and Diner both reach 3: the one listed first is the biggest.
  assert.deepEqual(rows.food.biggest, { id: 'a', label: 'Pizza', total: 3 });

  assert.deepEqual(rows.schools.perDay, [5, 0, 0]);
  assert.equal(rows.schools.perPlace, 5);
  assert.deepEqual(rows.schools.biggest, {
    id: 'c',
    label: 'Lincoln High',
    total: 5
  });
  assert.equal(rows.health.total, 2);

  // A group with a place but no infection: listed, zero, no biggest place.
  assert.equal(rows.retail.places, 1);
  assert.equal(rows.retail.total, 0);
  assert.equal(rows.retail.perPlace, 0);
  assert.equal(rows.retail.biggest, null);
});

test('a run without home counts has no home row and no home total', () => {
  const summary = summarizeSettings(
    daily([{ home: 99, places: { a: 2 } }], false),
    catalog
  );
  assert.equal(summary.hasHome, false);
  assert.equal(
    summary.rows.some((row) => row.key === 'home'),
    false
  );
  assert.equal(summary.total, 2);
});

test('a place listed twice counts once, and ids the catalog does not list are ignored', () => {
  const summary = summarizeSettings(
    daily([{ home: 0, places: { a: 4, zz: 100 } }]),
    [place('a', RESTAURANT, 'First'), place('a', SCHOOL, 'Second')]
  );
  const rows = byKey(summary);
  assert.equal(rows.food.places, 1);
  assert.equal(rows.food.total, 4);
  assert.equal(rows.schools, undefined);
  assert.equal(summary.total, 4);
});

test('a missing or unknown category goes to "other"', () => {
  const summary = summarizeSettings(
    daily([{ home: 0, places: { x: 3, y: 1 } }]),
    [place('x', ''), place('y', 'Uncategorized')]
  );
  const rows = byKey(summary);
  assert.equal(rows.other.places, 2);
  assert.equal(rows.other.total, 4);
  assert.equal(rows.other.biggest.id, 'x');
});

test('a run with no days or no places gives an empty summary', () => {
  const none = summarizeSettings(daily([]), catalog);
  assert.equal(none.days, 0);
  assert.equal(none.total, 0);
  for (const row of none.rows) assert.deepEqual(row.perDay, []);
  const noPlaces = summarizeSettings(threeDays, []);
  assert.deepEqual(
    noPlaces.rows.map((row) => row.key),
    ['home']
  );
  assert.equal(noPlaces.total, 5);
});

// A small seeded generator, so the random cases are the same on every run.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLES = [
  RESTAURANT,
  SCHOOL,
  DOCTOR,
  GROCERY,
  'Religious Organizations',
  'Urban Transit Systems',
  'Depository Credit Intermediation',
  'Building Finishing Contractors',
  'Wired and Wireless Telecommunications Carriers',
  'Museums, Historical Sites, and Similar Institutions',
  'Justice, Public Order, and Safety Activities',
  'Personal Care Services',
  'Death Care Services',
  'Something Unlisted',
  ''
];

function randomRun(seed) {
  const rand = random(seed);
  const placeCount = 1 + Math.floor(rand() * 40);
  const dayCount = 1 + Math.floor(rand() * 9);
  const places = Array.from({ length: placeCount }, (_, index) =>
    place(String(index), TITLES[Math.floor(rand() * TITLES.length)])
  );
  const days = Array.from({ length: dayCount }, () => {
    const counts = {};
    for (const entry of places) {
      if (rand() < 0.4) counts[entry.id] = Math.floor(rand() * 30);
    }
    return { home: Math.floor(rand() * 20), places: counts };
  });
  return { places, run: daily(days, rand() < 0.85) };
}

test('random runs: groups, places and totals agree with a plain recount', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const { places, run } = randomRun(seed);
    const summary = summarizeSettings(run, places);

    // Independent recount: walk every place and every day once.
    const expected = new Map();
    let everything = 0;
    for (const entry of places) {
      const key = placeGroupOf(entry.category);
      const slot = expected.get(key) ?? {
        places: 0,
        total: 0,
        perDay: run.days.map(() => 0)
      };
      slot.places += 1;
      run.days.forEach((day, index) => {
        const count = day.places[entry.id] ?? 0;
        slot.total += count;
        slot.perDay[index] += count;
        everything += count;
      });
      expected.set(key, slot);
    }
    if (run.hasHome) everything += run.days.reduce((s, d) => s + d.home, 0);

    assert.equal(summary.total, everything, `seed ${seed}`);
    const keys = summary.rows.filter((r) => r.key !== 'home').map((r) => r.key);
    assert.deepEqual(
      keys,
      PLACE_GROUPS.map((g) => g.id).filter((id) => expected.has(id)),
      `seed ${seed}`
    );
    for (const row of summary.rows) {
      if (row.key === 'home') continue;
      const slot = expected.get(row.key);
      assert.equal(row.places, slot.places, `seed ${seed} ${row.key}`);
      assert.equal(row.total, slot.total, `seed ${seed} ${row.key}`);
      assert.deepEqual(row.perDay, slot.perDay, `seed ${seed} ${row.key}`);
      assert.equal(row.perPlace, slot.total / slot.places);
      if (slot.total === 0) assert.equal(row.biggest, null);
      else assert.ok(row.biggest.total > 0 && row.biggest.total <= slot.total);
    }

    // Every plan keeps the total: folding and ranking only regroup it.
    for (const maxGroups of [0, 1, 3, MAX_GROUP_SERIES, 20]) {
      const plan = chooseSeries([summary], maxGroups);
      const series = stackSeries(summary, plan);
      const sum = series.reduce((s, entry) => s + entry.total, 0);
      assert.equal(sum, summary.total, `seed ${seed} max ${maxGroups}`);
      for (const entry of series) {
        assert.equal(
          entry.total,
          entry.perDay.reduce((s, v) => s + v, 0)
        );
      }
    }
  }
});

const summaryWith = (rows, days = 2, hasHome = true) => ({
  days,
  hasHome,
  total: rows.reduce((s, r) => s + r.total, 0),
  rows: rows.map((row) => ({
    label: row.key,
    perDay: row.perDay ?? new Array(days).fill(0),
    places: 1,
    perPlace: row.total,
    biggest: null,
    ...row
  }))
});

test('chooseSeries keeps home, ranks the groups, and folds only two or more', () => {
  const groups = PLACE_GROUPS.slice(0, 12).map((g, i) => ({
    key: g.id,
    total: 120 - i * 10,
    perDay: [120 - i * 10, 0]
  }));
  const summary = summaryWith([
    { key: 'home', total: 7, perDay: [7, 0] },
    ...groups
  ]);
  const plan = chooseSeries([summary]);
  // Home, the biggest groups, then the others folded into one.
  const shown = MAX_GROUP_SERIES;
  assert.deepEqual(plan.keys, [
    'home',
    ...groups.slice(0, shown).map((g) => g.key),
    'rest'
  ]);
  assert.deepEqual(
    plan.folded,
    groups.slice(shown).map((g) => g.key)
  );

  // Exactly one group over the limit: it is shown, not folded alone.
  const over = summaryWith(groups.slice(0, shown + 1));
  const planOver = chooseSeries([over]);
  assert.equal(planOver.keys.includes('rest'), false);
  assert.equal(planOver.keys.length, shown + 1);
  assert.deepEqual(planOver.folded, []);
});

test('chooseSeries drops home when it has no infections and groups with none', () => {
  const summary = summaryWith([
    { key: 'home', total: 0 },
    { key: 'food', total: 4, perDay: [4, 0] },
    { key: 'retail', total: 0 }
  ]);
  assert.deepEqual(chooseSeries([summary]).keys, ['food']);
  const none = summaryWith([{ key: 'home', total: 0 }], 2, true);
  assert.deepEqual(chooseSeries([none]).keys, []);
});

test('chooseSeries ranks by the combined total and breaks ties by table order', () => {
  const first = summaryWith([
    { key: 'schools', total: 10, perDay: [10, 0] },
    { key: 'food', total: 1, perDay: [1, 0] }
  ]);
  const second = summaryWith([
    { key: 'schools', total: 1, perDay: [1, 0] },
    { key: 'food', total: 20, perDay: [20, 0] }
  ]);
  // Combined: food 21, schools 11.
  assert.deepEqual(chooseSeries([first, second]).keys, ['food', 'schools']);
  const tie = summaryWith([
    { key: 'food', total: 5, perDay: [5, 0] },
    { key: 'schools', total: 5, perDay: [5, 0] }
  ]);
  // Same total: the table lists schools before food.
  assert.deepEqual(chooseSeries([tie]).keys, ['schools', 'food']);
  // The same plan serves two runs: a group one run lacks is a row of zeros.
  const plan = chooseSeries([
    first,
    summaryWith([{ key: 'food', total: 2, perDay: [2, 0] }])
  ]);
  const lacking = stackSeries(
    summaryWith([{ key: 'food', total: 2, perDay: [2, 0] }]),
    plan
  );
  assert.deepEqual(
    lacking.map((s) => [s.key, s.total]),
    [
      ['schools', 0],
      ['food', 2]
    ]
  );
});

test('chooseSeries with no room for groups still shows a single group', () => {
  const one = summaryWith([{ key: 'food', total: 3, perDay: [3, 0] }]);
  assert.deepEqual(chooseSeries([one], 0).keys, ['food']);
  const two = summaryWith([
    { key: 'food', total: 3, perDay: [3, 0] },
    { key: 'retail', total: 2, perDay: [2, 0] }
  ]);
  const plan = chooseSeries([two], 0);
  assert.deepEqual(plan.keys, ['rest']);
  assert.deepEqual(plan.folded, ['food', 'retail']);
  const [rest] = stackSeries(two, plan);
  assert.equal(rest.label, REST_LABEL);
  assert.deepEqual(rest.perDay, [5, 0]);
});

test('dayShares gives each day shares that add to one, and nothing for an empty day', () => {
  const series = [
    { key: 'home', label: 'h', perDay: [1, 0, 6], total: 7 },
    { key: 'food', label: 'f', perDay: [3, 0, 2], total: 5 }
  ];
  const shares = dayShares(series);
  assert.deepEqual(shares[0], [0.25, 0, 0.75]);
  assert.deepEqual(shares[1], [0.75, 0, 0.25]);
  assert.deepEqual(dayShares([]), []);
});

test('rankRows lists the biggest total first and keeps table order for ties', () => {
  const summary = summarizeSettings(threeDays, catalog);
  assert.deepEqual(
    rankRows(summary).map((row) => row.key),
    // food 6, home 5 and schools 5 (home is listed first), health 2, retail 0.
    ['food', 'home', 'schools', 'health', 'retail']
  );
});

test('formatShare rounds to whole percent and never shows a nonzero share as 0%', () => {
  const { formatShare } = categoryModule;
  assert.equal(formatShare(1, 2), '50%');
  assert.equal(formatShare(2, 3), '67%');
  assert.equal(formatShare(1, 1000), '<1%');
  assert.equal(formatShare(4, 1000), '<1%');
  assert.equal(formatShare(5, 1000), '1%');
  assert.equal(formatShare(0, 10), '0%');
  assert.equal(formatShare(10, 10), '100%');
  assert.equal(formatShare(1, 0), '');
  assert.equal(formatShare(-1, 5), '');
  assert.equal(formatShare(Number.NaN, 5), '');
});

test('formatPerPlace never writes an average above zero as 0', () => {
  const { formatPerPlace } = categoryModule;
  // One infection among 30 places is 0.033 per place.
  assert.equal(formatPerPlace(1 / 30), '<0.1');
  assert.equal(formatPerPlace(0.04999), '<0.1');
  assert.equal(formatPerPlace(0.05), '0.1');
  assert.equal(formatPerPlace(0.26), '0.3');
  assert.equal(formatPerPlace(3), '3');
  assert.equal(formatPerPlace(12.04), '12');
  assert.equal(formatPerPlace(1234.5), '1,234.5');
  // Exactly none stays 0, and no places means no average.
  assert.equal(formatPerPlace(0), '0');
  assert.equal(formatPerPlace(-0), '0');
  assert.equal(formatPerPlace(null), '');
  assert.equal(formatPerPlace(Number.NaN), '');
  assert.equal(formatPerPlace(Number.POSITIVE_INFINITY), '');
  assert.equal(formatPerPlace(-1), '');
});

test('describeMix gives the total and the biggest group of places', () => {
  const { describeMix } = categoryModule;
  const mix = describeMix(summarizeSettings(threeDays, catalog));
  assert.equal(mix.total, 18);
  assert.deepEqual(mix.topGroup, {
    label: 'Food & drink',
    total: 6,
    share: '33%'
  });

  const noHome = describeMix(
    summarizeSettings(daily([{ home: 0, places: { a: 1 } }], false), catalog)
  );
  assert.equal(noHome.total, 1);
  assert.equal(noHome.topGroup.label, 'Food & drink');

  const none = describeMix(
    summarizeSettings(daily([{ home: 0, places: {} }]), catalog)
  );
  assert.equal(none.total, 0);
  assert.equal(none.topGroup, null);
});

test('compareSettings sets the runs side by side, change = primary - reference', () => {
  const { compareSettings } = categoryModule;
  const reference = summarizeSettings(threeDays, catalog);
  const lockdown = daily([
    { home: 6, places: { a: 1, c: 2 } },
    { home: 3, places: { a: 1, d: 1 } },
    { home: 1, places: {} }
  ]);
  const primary = summarizeSettings(lockdown, catalog);
  const changes = compareSettings(reference, primary);
  const byKey = Object.fromEntries(changes.map((row) => [row.key, row]));
  // Home 5 -> 10, food 6 -> 2, schools 5 -> 2, health 2 -> 1, retail 0 -> 0.
  assert.deepEqual(byKey.home, {
    key: 'home',
    label: 'At home',
    places: 0,
    reference: 5,
    primary: 10,
    change: 5
  });
  assert.equal(byKey.food.change, -4);
  assert.equal(byKey.schools.change, -3);
  assert.equal(byKey.health.change, -1);
  assert.equal(byKey.retail.reference, 0);
  // The changes add up to the difference of the two totals.
  assert.equal(
    changes.reduce((sum, row) => sum + row.change, 0),
    primary.total - reference.total
  );
  assert.equal(
    compareSettings(reference, summarizeSettings(daily([]), catalog)),
    null
  );
});

test('compareSettings compares home only when both runs record it', () => {
  const { compareSettings } = categoryModule;
  const withHome = summarizeSettings(threeDays, catalog);
  const withoutHome = summarizeSettings(
    daily(
      threeDays.days.map((d) => ({ home: 0, places: d.places })),
      false
    ),
    catalog
  );
  const rows = compareSettings(withHome, withoutHome);
  assert.equal(
    rows.some((row) => row.key === 'home'),
    false
  );
  assert.equal(
    rows.some((row) => row.key === 'food'),
    true
  );
});

test('changeSeries gives the day by day change and refuses mismatched series', () => {
  const { changeSeries, tallestDay } = categoryModule;
  const base = [
    { key: 'home', label: 'At home', perDay: [4, 1], total: 5 },
    { key: 'food', label: 'Food & drink', perDay: [2, 4], total: 6 }
  ];
  const next = [
    { key: 'home', label: 'At home', perDay: [6, 3], total: 9 },
    { key: 'food', label: 'Food & drink', perDay: [1, 1], total: 2 }
  ];
  const diff = changeSeries(base, next);
  assert.deepEqual(
    diff.map((s) => s.perDay),
    [
      [2, 2],
      [-1, -3]
    ]
  );
  assert.deepEqual(
    diff.map((s) => s.total),
    [4, -4]
  );
  assert.equal(changeSeries(base, next.slice(1)), null);
  assert.equal(changeSeries(base, [next[1], next[0]]), null);
  assert.equal(
    changeSeries(base, [{ ...next[0], perDay: [1] }, next[1]]),
    null
  );
  // The shared y limit: the tallest day across both runs.
  assert.equal(tallestDay(base, next), 7);
  assert.equal(tallestDay([], []), 0);
});

test('the count axis ends on four equal whole steps at or above the data', () => {
  const { countAxisTop } = categoryModule;
  assert.equal(countAxisTop(1752), 2000);
  assert.equal(countAxisTop(2000), 2000);
  assert.equal(countAxisTop(2001), 2400);
  assert.equal(countAxisTop(8101), 10000);
  assert.equal(countAxisTop(5), 8);
  assert.equal(countAxisTop(0), 4);
  assert.equal(countAxisTop(Number.NaN), 4);
  assert.equal(countAxisTop(Number.POSITIVE_INFINITY), 4);
  for (let largest = 1; largest <= 20000; largest += 1) {
    const top = countAxisTop(largest);
    const step = top / 4;
    assert.ok(top >= largest, `${largest}`);
    assert.ok(Number.isInteger(step), `${largest}`);
    assert.match(String(step), /^(1|15|2|25|3|4|5|6|8)0*$/, `${largest}`);
    // The tallest bar fills most of the chart.
    assert.ok(largest <= 4 || largest / top >= 0.625, `${largest}`);
  }
});

test('formatChange and formatPercentChange always show a sign for a change', () => {
  const { formatChange, formatPercentChange } = categoryModule;
  assert.equal(formatChange(3), '+3');
  assert.equal(formatChange(-4), '−4');
  assert.equal(formatChange(0), '0');
  assert.equal(formatChange(12345), '+12,345');
  assert.equal(formatChange(Number.NaN), '');
  assert.equal(formatPercentChange(12, 100), '+12%');
  assert.equal(formatPercentChange(-8, 100), '−8%');
  assert.equal(formatPercentChange(0, 100), '0%');
  assert.equal(formatPercentChange(1, 1000), '+<1%');
  assert.equal(formatPercentChange(-1, 1000), '−<1%');
  assert.equal(formatPercentChange(-100, 100), '−100%');
  // No reference, no percentage.
  assert.equal(formatPercentChange(5, 0), '');
  assert.equal(formatPercentChange(0, 0), '');
  assert.equal(formatPercentChange(Number.NaN, 10), '');
  assert.equal(formatPercentChange(Number.POSITIVE_INFINITY, 10), '');
});

test('the series limit leaves room for home and the "rest" series within seven colours', () => {
  assert.equal(MAX_GROUP_SERIES, 5);
  assert.ok(MAX_GROUP_SERIES + 2 <= 7);
});

test('a day without a home count counts as zero at home when the run records home', () => {
  const run = daily([
    { home: 3, places: {} },
    { home: 2, places: {} }
  ]);
  run.days[1].home = null;
  const summary = summarizeSettings(run, []);
  assert.deepEqual(summary.rows[0].perDay, [3, 0]);
  assert.equal(summary.total, 3);
});

test('home is labelled "At home" in the series, and ranking sums the runs it is given', () => {
  const stacked = stackSeries(
    summarizeSettings(threeDays, catalog),
    chooseSeries([summarizeSettings(threeDays, catalog)])
  );
  assert.equal(stacked[0].key, 'home');
  assert.equal(stacked[0].label, 'At home');
  // Combined over two runs: schools 10 + 1 = 11 against food 1 + 5 = 6.
  const first = summaryWith([
    { key: 'schools', total: 10, perDay: [10, 0] },
    { key: 'food', total: 1, perDay: [1, 0] }
  ]);
  const second = summaryWith([
    { key: 'schools', total: 1, perDay: [1, 0] },
    { key: 'food', total: 5, perDay: [5, 0] }
  ]);
  assert.deepEqual(chooseSeries([first, second]).keys, ['schools', 'food']);
});

test('describeMix never names home as the biggest group of places, and a tie goes to the earlier group', () => {
  const { describeMix } = categoryModule;
  const homeHeavy = describeMix(
    summarizeSettings(daily([{ home: 50, places: { a: 2 } }]), catalog)
  );
  assert.equal(homeHeavy.topGroup.label, 'Food & drink');
  assert.equal(homeHeavy.total, 52);
  // Food and schools both 4: the table lists schools first.
  const tied = describeMix(
    summarizeSettings(
      daily([{ home: 0, places: { a: 2, b: 2, c: 4 } }]),
      catalog
    )
  );
  assert.equal(tied.topGroup.label, 'Schools & education');
});

test('compareSettings reports the number of places of each group', () => {
  const { compareSettings } = categoryModule;
  const rows = compareSettings(
    summarizeSettings(threeDays, catalog),
    summarizeSettings(threeDays, catalog)
  );
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row.places]));
  assert.equal(byKey.food, 2);
  assert.equal(byKey.schools, 1);
  assert.equal(byKey.home, 0);
});

test('changeSeries refuses series lists of different length even when the start matches', () => {
  const { changeSeries } = categoryModule;
  const base = [{ key: 'home', label: 'At home', perDay: [1], total: 1 }];
  const longer = [
    ...base,
    { key: 'food', label: 'Food & drink', perDay: [1], total: 1 }
  ];
  assert.equal(changeSeries(base, longer), null);
  assert.equal(changeSeries(longer, base), null);
});

test('formatPercentChange rounds a change of about one percent to 1%, not "<1%"', () => {
  const { formatPercentChange } = categoryModule;
  assert.equal(formatPercentChange(7, 1000), '+1%');
  assert.equal(formatPercentChange(-7, 1000), '−1%');
  assert.equal(formatPercentChange(49, 10000), '+<1%');
});

test('shares and percent changes of exactly a half percent round up, as written by hand', () => {
  const { formatShare, formatPercentChange } = categoryModule;
  // 57 of 200 is exactly 28.5%; 57 / 200 * 100 would be 28.499999999999996.
  assert.equal(formatShare(57, 200), '29%');
  assert.equal(formatChangeBoth(57, 200), '+29%');
  assert.equal(formatChangeBoth(-57, 200), '−29%');
  // Exactly 0.5% is not "<1%"; just below it is.
  assert.equal(formatShare(1, 200), '1%');
  assert.equal(formatShare(99, 200000), '<1%');
  assert.equal(formatPercentChange(1, 200), '+1%');
  // Every whole count against a hundred is its own percent, rounded exactly.
  for (let part = 1; part <= 100; part += 1) {
    assert.equal(formatShare(part, 100), `${part}%`);
  }
  // A half over any denominator that makes it exact (x.5 percent).
  for (let whole = 200; whole <= 4000; whole += 200) {
    for (let k = 1; k <= 40; k += 1) {
      const part = (whole / 200) * (2 * k + 1); // (2k + 1) / 2 percent
      const expected = Math.floor((2 * k + 1) / 2) + 1;
      assert.equal(
        formatShare(part, whole),
        `${expected}%`,
        `${part} of ${whole}`
      );
    }
  }
});

function formatChangeBoth(change, reference) {
  return categoryModule.formatPercentChange(change, reference);
}

test('categoryCoverage tells a run without categories from one whose categories are unknown', () => {
  const { categoryCoverage } = categoryModule;
  assert.equal(categoryCoverage([place('a', RESTAURANT)]), 'grouped');
  // One recognized place among unknown ones is enough.
  assert.equal(
    categoryCoverage([place('a', 'Crop Production'), place('b', SCHOOL)]),
    'grouped'
  );
  // The placeholder outside the zone is a group of its own.
  assert.equal(categoryCoverage([place('a', 'External')]), 'grouped');
  assert.equal(
    categoryCoverage([place('a', 'Crop Production')]),
    'unrecognized'
  );
  assert.equal(
    categoryCoverage([place('a', ''), place('b', 'Crop Production')]),
    'unrecognized'
  );
  // toHeatPlaces writes "Uncategorized" for a place without a category.
  assert.equal(
    categoryCoverage([place('a', 'Uncategorized'), place('b', '  ')]),
    'none'
  );
  assert.equal(categoryCoverage([]), 'none');
});

test('a category that is not text does not stop the view', () => {
  const { categoryCoverage } = categoryModule;
  assert.equal(categoryCoverage([place('a', 7225)]), 'none');
  assert.equal(categoryCoverage([place('a', 7225), place('b', RESTAURANT)]), 'grouped');
});

test('less than all is never written as 100%', () => {
  const { formatShare, formatPercentChange } = categoryModule;
  assert.equal(formatShare(10827, 10828), '>99%');
  assert.equal(formatShare(995, 1000), '>99%');
  assert.equal(formatShare(994, 1000), '99%');
  assert.equal(formatShare(10828, 10828), '100%');
  assert.equal(formatPercentChange(-10827, 10828), '−99.9%');
  assert.equal(formatPercentChange(-17753, 17754), '−99.9%');
  assert.equal(formatPercentChange(-995, 1000), '−99.5%');
  assert.equal(formatPercentChange(-994, 1000), '−99%');
  assert.equal(formatPercentChange(-1000, 1000), '−100%');
  // A rise has no such ceiling.
  assert.equal(formatPercentChange(996, 1000), '+100%');
});
