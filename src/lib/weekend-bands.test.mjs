import assert from 'node:assert/strict';
import { test } from 'node:test';

const { weekendBands } = await import('./weekend-bands.ts');

// The x values of a chart that plots hours 1..n, like an n hour run.
const hours = (n) => Array.from({ length: n }, (_, i) => i + 1);

// 2021-04-01 is a Thursday, 2021-04-05 a Monday, 2021-04-03 a Saturday and
// 2021-04-04 a Sunday.
const THU = '2021-04-01T00:00:00.000Z';
const MON = '2021-04-05T00:00:00.000Z';

test('public run 178 (starts Thursday): Saturday and Sunday are one band, 48 to 96', () => {
  assert.deepEqual(weekendBands(THU, hours(120)), [{ from: 48, to: 96 }]);
});

test('a 720 hour run from Thursday has a band every 168 hours and clips the last one away', () => {
  // The fifth weekend would start exactly at hour 720, where the plot ends.
  assert.deepEqual(weekendBands(THU, hours(720)), [
    { from: 48, to: 96 },
    { from: 216, to: 264 },
    { from: 384, to: 432 },
    { from: 552, to: 600 }
  ]);
});

test('the local 28 day zone starts on a Monday: four weekends', () => {
  assert.deepEqual(weekendBands(MON, hours(672)), [
    { from: 120, to: 168 },
    { from: 288, to: 336 },
    { from: 456, to: 504 },
    { from: 624, to: 672 }
  ]);
});

test('the default 84 hour run from Thursday: the weekend is cut at the last plotted hour', () => {
  assert.deepEqual(weekendBands(THU, hours(84)), [{ from: 48, to: 84 }]);
});

test('a run that fits inside the working week has no band', () => {
  assert.deepEqual(weekendBands(MON, hours(100)), []);
});

test('a start that is not at midnight moves the edges (public runs 150 and 160 start at 04:00Z)', () => {
  // Saturday 00:00Z is 44 hours after Thursday 04:00Z, Monday 00:00Z is 92.
  assert.deepEqual(weekendBands('2021-04-01T04:00:00.000Z', hours(120)), [
    { from: 44, to: 92 }
  ]);
});

test('a start in the middle of an hour moves the edges by the fraction', () => {
  assert.deepEqual(weekendBands('2021-04-01T06:30:00.000Z', hours(120)), [
    { from: 41.5, to: 89.5 }
  ]);
});

test('a run that starts on a Saturday afternoon begins inside a band', () => {
  assert.deepEqual(weekendBands('2021-04-03T12:00:00.000Z', hours(100)), [
    { from: 1, to: 36 }
  ]);
});

test('a run that starts on a Sunday: the first band is Sunday alone', () => {
  assert.deepEqual(weekendBands('2021-04-04T00:00:00.000Z', hours(200)), [
    { from: 1, to: 24 },
    { from: 144, to: 192 }
  ]);
});

test('a date without a time is midnight UTC, like the map clock reads it', () => {
  assert.deepEqual(weekendBands('2021-04-01', hours(120)), [
    { from: 48, to: 96 }
  ]);
});

test('an offset in the string is the same instant (04:00Z written as midnight at -04:00)', () => {
  assert.deepEqual(weekendBands('2021-04-01T00:00:00-04:00', hours(120)), [
    { from: 44, to: 92 }
  ]);
});

test('the band is cut to the plotted hours', () => {
  assert.deepEqual(weekendBands(THU, [60, 61, 62, 80]), [{ from: 60, to: 80 }]);
});

test('the order of the times does not matter', () => {
  assert.deepEqual(
    weekendBands(THU, [...hours(120)].reverse()),
    weekendBands(THU, hours(120))
  );
});

test('a plot that starts at hour 0 includes the first hour', () => {
  assert.deepEqual(weekendBands('2021-04-03T00:00:00.000Z', [0, 1, 2, 3]), [
    { from: 0, to: 3 }
  ]);
});

test('times that are not finite numbers are ignored', () => {
  assert.deepEqual(
    weekendBands(THU, [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      undefined,
      null,
      '50',
      ...hours(120)
    ]),
    [{ from: 48, to: 96 }]
  );
});

test('no plotted hours, or only one, gives no band', () => {
  assert.deepEqual(weekendBands(THU, []), []);
  assert.deepEqual(weekendBands(THU, [60]), []);
  assert.deepEqual(weekendBands(THU, [60, 60, 60]), []);
  assert.deepEqual(weekendBands(THU, [Number.NaN]), []);
});

test('a start date that cannot be read gives no band', () => {
  for (const bad of [
    undefined,
    null,
    '',
    '   ',
    'not a date',
    '2021-13-45',
    20210401,
    {},
    [],
    new Date(THU),
    true
  ]) {
    assert.deepEqual(weekendBands(bad, hours(120)), [], String(bad));
  }
});

test('a span far longer than any run is refused rather than walked day by day', () => {
  assert.deepEqual(weekendBands(THU, [0, 1e9]), []);
  assert.deepEqual(weekendBands(THU, [-1e9, 1]), []);
  // A long but possible run still works: 3000 days.
  assert.ok(weekendBands(THU, [0, 3000 * 24]).length > 400);
});

test('times before the start are covered too', () => {
  // x = -48 is Tuesday 00:00Z, x = -24 Wednesday: no weekend before Thursday.
  assert.deepEqual(weekendBands(THU, [-48, 20]), []);
  // x = -96 is Sunday 00:00Z and x = -72 is Monday: a band of one day.
  assert.deepEqual(weekendBands(THU, [-100, -60]), [{ from: -100, to: -72 }]);
});

test('bands are sorted, apart from each other and inside the plotted hours', () => {
  for (const start of [THU, MON, '2021-04-03T17:15:00.000Z']) {
    const bands = weekendBands(start, hours(1000));
    assert.ok(bands.length > 0);
    let end = Number.NEGATIVE_INFINITY;
    for (const band of bands) {
      assert.ok(band.from < band.to);
      assert.ok(band.from > end, 'bands touch or overlap');
      assert.ok(band.from >= 1 && band.to <= 1000);
      end = band.to;
    }
  }
});

test('the bands match the calendar for every half hour start of a week', () => {
  // The oracle asks the calendar directly: the instant that is x hours after
  // the start is on a Saturday or Sunday (UTC) or it is not. Sample points are
  // quarter hours, so none sits on a day edge for a start on the half hour.
  const startOfWeek = Date.UTC(2021, 3, 5); // Monday 00:00Z
  const times = hours(400);
  for (let step = 0; step < 7 * 48; step += 1) {
    const startMs = startOfWeek + step * 30 * 60 * 1000;
    const bands = weekendBands(new Date(startMs).toISOString(), times);
    for (let hour = 1; hour < 400; hour += 1) {
      for (const fraction of [0.25, 0.75]) {
        const x = hour + fraction;
        const day = new Date(startMs + x * 3600000).getUTCDay();
        const expected = day === 0 || day === 6;
        const actual = bands.some((band) => band.from <= x && x < band.to);
        assert.equal(
          actual,
          expected,
          `start ${new Date(startMs).toISOString()}, x ${x}`
        );
      }
    }
  }
});

test('a start before 1970 that is not at midnight is read too', () => {
  // 1969-12-31 06:00Z is a Wednesday: Saturday 00:00Z is 66 hours later and
  // Monday 00:00Z is 114.
  assert.deepEqual(weekendBands('1969-12-31T06:00:00.000Z', hours(150)), [
    { from: 66, to: 114 }
  ]);
});

test('the date of a start before 1970 or far in the future is read too', () => {
  // 1969-12-31 was a Wednesday; Saturday 00:00Z is 72 hours later.
  assert.deepEqual(weekendBands('1969-12-31T00:00:00.000Z', hours(120)), [
    { from: 72, to: 120 }
  ]);
  // 2100-01-01 is a Friday: Saturday starts 24 hours in.
  assert.deepEqual(weekendBands('2100-01-01T00:00:00.000Z', hours(100)), [
    { from: 24, to: 72 }
  ]);
});

test('hours past the safe integers give no bands instead of looping for ever', () => {
  assert.deepEqual(weekendBands(THU, [1e18, 1e18 + 256]), []);
  assert.deepEqual(weekendBands(THU, [-1e18 - 256, -1e18]), []);
});
