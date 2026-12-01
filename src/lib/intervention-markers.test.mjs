import assert from 'node:assert/strict';
import { test } from 'node:test';

const { interventionMarkers } = await import('./intervention-markers.ts');

const OFF_ROW = {
  mask: 0,
  time: 0,
  selfiso: 0,
  vaccine: 0,
  capacity: 1,
  lockdown: 0
};

// The x values of a chart that plots hours 1..720, like a 720 hour run.
const HOURS = Array.from({ length: 720 }, (_, i) => i + 1);

const meta = (...rows) => ({ interventions: rows });

test('a run with only the all-off first row has no markers', () => {
  assert.deepEqual(interventionMarkers(meta(OFF_ROW), HOURS), []);
});

test('public run 178: mask 50% and vaccine 65% from hour 264', () => {
  const markers = interventionMarkers(
    meta(OFF_ROW, {
      mask: 0.5,
      time: 264,
      selfiso: 0,
      vaccine: 0.65,
      capacity: 1,
      lockdown: 0
    }),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 264, at: 264, row: 0, side: 'right', text: 'Mask 50%, Vaccine 65%' }
  ]);
});

test('public run 172: six rows, each marker says only what changed', () => {
  const rows = [
    OFF_ROW,
    { mask: 0, time: 10, selfiso: 0.58, vaccine: 0, capacity: 1, lockdown: 0 },
    {
      mask: 0.29,
      time: 14,
      selfiso: 0,
      vaccine: 0.61,
      capacity: 1,
      lockdown: 0.75
    },
    {
      mask: 0,
      time: 16,
      selfiso: 0.35,
      vaccine: 0.47,
      capacity: 1,
      lockdown: 0.99
    },
    { mask: 1, time: 176, selfiso: 0, vaccine: 0, capacity: 1, lockdown: 0 },
    {
      mask: 0.29,
      time: 309,
      selfiso: 0,
      vaccine: 0,
      capacity: 1,
      lockdown: 0.75
    }
  ];
  assert.deepEqual(interventionMarkers(meta(...rows), HOURS), [
    { time: 10, at: 10, row: 0, side: 'right', text: 'Self-isolation 58%' },
    {
      time: 14,
      at: 14,
      row: 1,
      side: 'right',
      text: 'Mask 29%, Vaccine 61%, Self-isolation off, Lockdown 75%'
    },
    {
      time: 16,
      at: 16,
      row: 2,
      side: 'right',
      text: 'Mask off, Vaccine 47%, Self-isolation 35%, Lockdown 99%'
    },
    {
      time: 176,
      at: 176,
      row: 0,
      side: 'right',
      text: 'Mask 100%, Vaccine off, Self-isolation off, Lockdown off'
    },
    {
      time: 309,
      at: 309,
      row: 0,
      side: 'right',
      text: 'Mask 29%, Lockdown 75%'
    }
  ]);
});

test('a row that repeats the levels before it makes no marker', () => {
  const on = { ...OFF_ROW, time: 24, lockdown: 0.5 };
  const markers = interventionMarkers(
    meta(OFF_ROW, on, { ...on, time: 48 }, { ...on, time: 72 }),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 24, at: 24, row: 0, side: 'right', text: 'Lockdown 50%' }
  ]);
});

test('rows are used in time order, however they were listed', () => {
  const markers = interventionMarkers(
    meta({ ...OFF_ROW, time: 100, mask: 0.3, lockdown: 0.5 }, OFF_ROW, {
      ...OFF_ROW,
      time: 50,
      mask: 0.3
    }),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 50, at: 50, row: 0, side: 'right', text: 'Mask 30%' },
    { time: 100, at: 100, row: 0, side: 'right', text: 'Lockdown 50%' }
  ]);
  // The same rows in the order a user would list them give the same markers.
  assert.deepEqual(
    interventionMarkers(
      meta(
        OFF_ROW,
        { ...OFF_ROW, time: 50, mask: 0.3 },
        { ...OFF_ROW, time: 100, mask: 0.3, lockdown: 0.5 }
      ),
      HOURS
    ),
    markers
  );
});

test('two rows at the same hour: the last one listed wins, as in the simulator', () => {
  const markers = interventionMarkers(
    meta(
      OFF_ROW,
      { ...OFF_ROW, time: 60, mask: 0.2 },
      { ...OFF_ROW, time: 60, mask: 0.8 }
    ),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 60, at: 60, row: 0, side: 'right', text: 'Mask 80%' }
  ]);
});

test('the first row applies from the start whatever time it carries', () => {
  const markers = interventionMarkers(
    meta({ ...OFF_ROW, time: 30, lockdown: 0.4 }),
    HOURS
  );
  // time 0, drawn at the first plotted hour (1).
  assert.deepEqual(markers, [
    { time: 0, at: 1, row: 0, side: 'right', text: 'Lockdown 40%' }
  ]);
});

test('a change before the first plotted hour is drawn at the first plotted hour', () => {
  const markers = interventionMarkers(
    meta(OFF_ROW, { ...OFF_ROW, time: 1, mask: 0.5 }),
    [5, 6, 7, 8]
  );
  assert.deepEqual(markers, [
    { time: 1, at: 5, row: 0, side: 'right', text: 'Mask 50%' }
  ]);
});

test('a change after the last plotted hour is left out', () => {
  const markers = interventionMarkers(
    meta(
      OFF_ROW,
      { ...OFF_ROW, time: 100, mask: 0.5 },
      { ...OFF_ROW, time: 721, lockdown: 0.5 }
    ),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 100, at: 100, row: 0, side: 'right', text: 'Mask 50%' }
  ]);
  // A change exactly at the last plotted hour is still drawn.
  assert.equal(
    interventionMarkers(
      meta(OFF_ROW, { ...OFF_ROW, time: 720, mask: 1 }),
      HOURS
    ).length,
    1
  );
});

test('capacity is a multiplier, not a percentage', () => {
  const markers = interventionMarkers(
    meta(OFF_ROW, { ...OFF_ROW, time: 12, capacity: 0.5 }),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 12, at: 12, row: 0, side: 'right', text: 'Capacity ×0.5' }
  ]);
  const back = interventionMarkers(
    meta(
      OFF_ROW,
      { ...OFF_ROW, time: 12, capacity: 0.5 },
      { ...OFF_ROW, time: 24 }
    ),
    HOURS
  );
  assert.equal(back[1].text, 'Capacity off');
});

test('percentages keep a decimal only when there is one', () => {
  const markers = interventionMarkers(
    meta(OFF_ROW, { ...OFF_ROW, time: 5, mask: 0.295, vaccine: 0.004 }),
    HOURS
  );
  assert.equal(markers[0].text, 'Mask 29.5%, Vaccine 0.4%');
});

test('a level that is missing counts as off', () => {
  const markers = interventionMarkers(
    meta({ time: 0 }, { time: 40, lockdown: 0.5 }),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 40, at: 40, row: 0, side: 'right', text: 'Lockdown 50%' }
  ]);
});

test('metadata that is missing or the wrong shape gives no markers', () => {
  for (const bad of [
    undefined,
    null,
    'text',
    42,
    [],
    {},
    { interventions: null },
    { interventions: 'none' },
    { interventions: {} },
    { interventions: [] }
  ]) {
    assert.deepEqual(interventionMarkers(bad, HOURS), [], JSON.stringify(bad));
  }
});

test('a row that cannot be trusted is left out and the others still count', () => {
  const good = { ...OFF_ROW, time: 200, lockdown: 0.5 };
  const bad = [
    null,
    7,
    'x',
    [],
    { ...OFF_ROW, time: Number.NaN, mask: 0.5 },
    { ...OFF_ROW, time: -5, mask: 0.5 },
    { ...OFF_ROW, time: '50', mask: 0.5 },
    { ...OFF_ROW, time: Number.POSITIVE_INFINITY, mask: 0.5 },
    { ...OFF_ROW, time: 50, mask: '0.5' },
    { ...OFF_ROW, time: 50, mask: Number.NaN },
    { ...OFF_ROW, time: 50, mask: 1.5 },
    { ...OFF_ROW, time: 50, vaccine: -0.1 },
    { ...OFF_ROW, time: 50, capacity: -1 }
  ];
  for (const row of bad) {
    assert.deepEqual(
      interventionMarkers(meta(OFF_ROW, row, good), HOURS),
      [{ time: 200, at: 200, row: 0, side: 'right', text: 'Lockdown 50%' }],
      JSON.stringify(row)
    );
  }
});

test('a capacity multiplier above 1 is allowed, a share above 1 is not', () => {
  assert.equal(
    interventionMarkers(
      meta(OFF_ROW, { ...OFF_ROW, time: 9, capacity: 2 }),
      HOURS
    )[0].text,
    'Capacity ×2'
  );
  assert.deepEqual(
    interventionMarkers(
      meta(OFF_ROW, { ...OFF_ROW, time: 9, lockdown: 1.2 }),
      HOURS
    ),
    []
  );
});

test('no plotted hours, or no usable ones, means no markers', () => {
  const rows = meta(OFF_ROW, { ...OFF_ROW, time: 10, mask: 0.5 });
  assert.deepEqual(interventionMarkers(rows, []), []);
  assert.deepEqual(interventionMarkers(rows, [Number.NaN, Number.NaN]), []);
  // Unusable x values are ignored; the usable ones set the range.
  assert.deepEqual(interventionMarkers(rows, [Number.NaN, 1, 50, 'a']), [
    { time: 10, at: 10, row: 0, side: 'right', text: 'Mask 50%' }
  ]);
});

test('the input is not changed', () => {
  const input = meta({ ...OFF_ROW, time: 100, lockdown: 0.5 }, OFF_ROW, {
    ...OFF_ROW,
    time: 50,
    mask: 0.3
  });
  const copy = JSON.parse(JSON.stringify(input));
  interventionMarkers(input, HOURS);
  assert.deepEqual(input, copy);
});

test('a chart with a single plotted hour still gets the markers up to it', () => {
  const rows = meta(OFF_ROW, { ...OFF_ROW, time: 5, mask: 0.5 });
  assert.deepEqual(interventionMarkers(rows, [5]), [
    { time: 5, at: 5, row: 0, side: 'right', text: 'Mask 50%' }
  ]);
  assert.deepEqual(interventionMarkers(rows, [4]), []);
});

test('an infinite plotted hour does not stretch the range', () => {
  const rows = meta(OFF_ROW, { ...OFF_ROW, time: 400, mask: 0.5 });
  assert.deepEqual(
    interventionMarkers(rows, [1, 100, Number.POSITIVE_INFINITY]),
    []
  );
  assert.deepEqual(
    interventionMarkers(rows, [Number.NEGATIVE_INFINITY, 1, 700]),
    [{ time: 400, at: 400, row: 0, side: 'left', text: 'Mask 50%' }]
  );
});

test('a level that is null counts as off, like one that is missing', () => {
  const markers = interventionMarkers(
    meta(
      { ...OFF_ROW, mask: null },
      { ...OFF_ROW, time: 30, mask: null, lockdown: 0.5 }
    ),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 30, at: 30, row: 0, side: 'right', text: 'Lockdown 50%' }
  ]);
});

test('a row with one unreadable level is dropped whole, not read as zero', () => {
  // Its lockdown change must not be shown while its mask is unreadable.
  const markers = interventionMarkers(
    meta(OFF_ROW, { ...OFF_ROW, time: 50, mask: 'half', lockdown: 0.5 }),
    HOURS
  );
  assert.deepEqual(markers, []);
});

test('rows at the earliest hour: the first holds until then, the last from then on', () => {
  // Simulator: before minute 1440 bisect gives -1, floored to the first row;
  // from minute 1440 it gives the last row listed at hour 24.
  const markers = interventionMarkers(
    meta(
      { ...OFF_ROW, time: 24, mask: 0.2 },
      { ...OFF_ROW, time: 24, mask: 0.8 }
    ),
    [1, 23, 24, 25]
  );
  assert.deepEqual(markers, [
    { time: 0, at: 1, row: 0, side: 'right', text: 'Mask 20%' },
    { time: 24, at: 24, row: 0, side: 'left', text: 'Mask 80%' }
  ]);
  // A row in the middle of three at that hour never applies.
  const three = interventionMarkers(
    meta(
      { ...OFF_ROW, time: 24, mask: 0.2 },
      { ...OFF_ROW, time: 24, mask: 0.5 },
      { ...OFF_ROW, time: 24, mask: 0.8 }
    ),
    [1, 23, 24, 25]
  );
  assert.deepEqual(
    three.map((marker) => marker.text),
    ['Mask 20%', 'Mask 80%']
  );
  // Same levels twice at the earliest hour: nothing changes there.
  assert.deepEqual(
    interventionMarkers(
      meta(
        { ...OFF_ROW, time: 24, mask: 0.2 },
        { ...OFF_ROW, time: 24, mask: 0.2 }
      ),
      [1, 23, 24, 25]
    ),
    [{ time: 0, at: 1, row: 0, side: 'right', text: 'Mask 20%' }]
  );
});

test('rows at hour 0: the last one listed is in force from the first step', () => {
  const markers = interventionMarkers(
    meta(
      { ...OFF_ROW, time: 0, mask: 0.2 },
      { ...OFF_ROW, time: 0, mask: 0.8 }
    ),
    HOURS
  );
  assert.deepEqual(markers, [
    { time: 0, at: 1, row: 0, side: 'right', text: 'Mask 80%' }
  ]);
});

test('numbers of lines that sit close together take different rows', () => {
  // Four changes that all fall before the first plotted hour share one spot.
  const clamped = interventionMarkers(
    meta(
      { ...OFF_ROW, time: 0, mask: 0.1 },
      { ...OFF_ROW, time: 0.25, mask: 0.2 },
      { ...OFF_ROW, time: 0.5, mask: 0.3 },
      { ...OFF_ROW, time: 0.75, mask: 0.4 }
    ),
    [1, 2]
  );
  assert.deepEqual(
    clamped.map((marker) => [marker.at, marker.row]),
    [
      [1, 0],
      [1, 1],
      [1, 2],
      [1, 3]
    ]
  );
  // A row is used again once the markers that held it are far enough back.
  const spread = interventionMarkers(
    meta(
      OFF_ROW,
      { ...OFF_ROW, time: 10, mask: 0.1 },
      { ...OFF_ROW, time: 14, mask: 0.2 },
      { ...OFF_ROW, time: 16, mask: 0.3 },
      { ...OFF_ROW, time: 20, mask: 0.4 },
      { ...OFF_ROW, time: 100, mask: 0.5 }
    ),
    HOURS
  );
  assert.deepEqual(
    spread.map((marker) => marker.row),
    [0, 1, 2, 3, 0]
  );
});

test('the distance that counts as close is 6% of the plotted hours, edge included', () => {
  const rows = (hour) =>
    interventionMarkers(
      meta(
        OFF_ROW,
        { ...OFF_ROW, time: 10, mask: 0.1 },
        { ...OFF_ROW, time: hour, mask: 0.2 }
      ),
      [0, 100]
    ).map((marker) => marker.row);
  assert.deepEqual(rows(16), [0, 1]);
  assert.deepEqual(rows(16.5), [0, 0]);
});

test('with a single plotted hour every marker shares one spot, so each takes its own row', () => {
  const markers = interventionMarkers(
    meta(
      OFF_ROW,
      { ...OFF_ROW, time: 2, mask: 0.1 },
      { ...OFF_ROW, time: 4, mask: 0.2 }
    ),
    [5]
  );
  assert.deepEqual(
    markers.map((marker) => [marker.at, marker.row]),
    [
      [5, 0],
      [5, 1]
    ]
  );
});

test('the number is drawn right of its line, or left of it in the right half of the chart', () => {
  // Plotted hours 0..100, so the middle is 50.
  const sides = (...hours) =>
    interventionMarkers(
      meta(
        OFF_ROW,
        ...hours.map((time, i) => ({ ...OFF_ROW, time, mask: (i + 1) / 10 }))
      ),
      [0, 100]
    ).map((marker) => marker.side);
  assert.deepEqual(sides(10, 50, 50.5, 90), ['right', 'right', 'left', 'left']);
});

test('numbers that would face each other need more room than numbers that do not', () => {
  // Plotted hours 0..100: the gap is 6 hours, and 18 for numbers facing each
  // other (first one right of its line, second one left of its line).
  const rows = (a, b) =>
    interventionMarkers(
      meta(
        OFF_ROW,
        { ...OFF_ROW, time: a, mask: 0.1 },
        { ...OFF_ROW, time: b, mask: 0.2 }
      ),
      [0, 100]
    ).map((marker) => [marker.side, marker.row]);
  // 46 is left of the middle and 53 right of it: they face each other.
  assert.deepEqual(rows(46, 53), [
    ['right', 0],
    ['left', 1]
  ]);
  assert.deepEqual(rows(46, 64), [
    ['right', 0],
    ['left', 1]
  ]); // 18 apart
  assert.deepEqual(rows(46, 65), [
    ['right', 0],
    ['left', 0]
  ]); // 19 apart
  // Two on the same side keep the plain gap of 6 hours.
  assert.deepEqual(rows(10, 16), [
    ['right', 0],
    ['right', 1]
  ]);
  assert.deepEqual(rows(10, 17), [
    ['right', 0],
    ['right', 0]
  ]);
  assert.deepEqual(rows(70, 76), [
    ['left', 0],
    ['left', 1]
  ]);
  assert.deepEqual(rows(70, 77), [
    ['left', 0],
    ['left', 0]
  ]);
});

test('only 8 rows of numbers fit: later close markers get no number and take no row', () => {
  const many = (count, ...far) =>
    interventionMarkers(
      meta(
        ...Array.from({ length: count }, (_, i) => ({
          ...OFF_ROW,
          time: i / 20,
          mask: (i + 1) / 100
        })),
        ...far
      ),
      [1, 100]
    ).map((marker) => marker.row);
  assert.deepEqual(many(8), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(many(9), [0, 1, 2, 3, 4, 5, 6, 7, null]);
  assert.deepEqual(many(12), [0, 1, 2, 3, 4, 5, 6, 7, null, null, null, null]);
  // A marker far from the crowd still gets a number, on the first row.
  assert.deepEqual(many(10, { ...OFF_ROW, time: 90, lockdown: 0.5 }), [
    0,
    1,
    2,
    3,
    4,
    5,
    6,
    7,
    null,
    null,
    0
  ]);
});

test('how close is close depends on the span of plotted hours, not on where they start', () => {
  // Hours 101..200: 6% of the span is 5.94 hours. Markers 8 hours apart are
  // not close; markers 4 hours apart are.
  const hours = Array.from({ length: 100 }, (_, i) => i + 101);
  const rows = (a, b) =>
    interventionMarkers(
      meta(
        OFF_ROW,
        { ...OFF_ROW, time: a, mask: 0.1 },
        { ...OFF_ROW, time: b, mask: 0.2 }
      ),
      hours
    ).map((marker) => marker.row);
  assert.deepEqual(rows(110, 118), [0, 0]);
  assert.deepEqual(rows(110, 114), [0, 1]);
});

test('a lone row whose time is infinite is not trusted, so it gives no markers', () => {
  assert.deepEqual(
    interventionMarkers(
      meta({ ...OFF_ROW, time: Number.POSITIVE_INFINITY, mask: 0.5 }),
      HOURS
    ),
    []
  );
});

test('numbers have at most two digits: lines after the 99th get none', () => {
  // 98 changes crowded into the first 98 hours of a 720 hour chart, then three
  // far from them and from each other (well beyond the spacing of numbers).
  const crowd = Array.from({ length: 98 }, (_, i) => ({
    ...OFF_ROW,
    time: i,
    mask: i % 2 ? 0.5 : 0.25
  }));
  const rows = interventionMarkers(
    meta(
      ...crowd,
      { ...OFF_ROW, time: 300, mask: 0.1 },
      { ...OFF_ROW, time: 400, mask: 0.2 },
      { ...OFF_ROW, time: 500, mask: 0.3 }
    ),
    HOURS
  ).map((marker) => marker.row);
  assert.equal(rows.length, 101);
  // The 99th line is still numbered, on the first row; the 100th and 101st
  // would be too (they are far from every number near them) but have three digits.
  assert.equal(rows[98], 0);
  assert.deepEqual(rows.slice(99), [null, null]);
});
