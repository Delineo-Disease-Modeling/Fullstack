import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  createRunWatcher,
  interventionMarkers,
  isStillProcessing,
  lastHourOf,
  readRunInterventions,
  waitForRunEnd
} = await import('./intervention-markers.ts');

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

test('one row that cannot be trusted leaves the whole schedule unknown', () => {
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
      [],
      JSON.stringify(row)
    );
  }
  // A hole in the list is such a row as well.
  const holed = [OFF_ROW, good];
  holed.length = 3;
  assert.deepEqual(interventionMarkers({ interventions: holed }, HOURS), []);
});

test('an unreadable row at a shared hour does not let the row before it stand', () => {
  // The last row at hour 12 holds in the simulator; it cannot be read here, so
  // "Mask 80%" must not be claimed for that hour.
  assert.deepEqual(
    interventionMarkers(
      meta(
        OFF_ROW,
        { ...OFF_ROW, time: 12, mask: 0.8 },
        { ...OFF_ROW, time: 12, vaccine: 'x' }
      ),
      HOURS
    ),
    []
  );
});

test('no change is drawn after the run had ended, on a longer chart', () => {
  // A 24 hour run under a 72 hour run: its row at hour 48 never happened.
  const rows = meta(
    OFF_ROW,
    { ...OFF_ROW, time: 12, mask: 0.5 },
    { ...OFF_ROW, time: 24, lockdown: 0.5 },
    { ...OFF_ROW, time: 48, vaccine: 0.5 }
  );
  const merged = Array.from({ length: 72 }, (_, i) => i + 1);
  assert.deepEqual(
    interventionMarkers(rows, merged, 24).map((marker) => marker.time),
    [12, 24]
  );
  // Without a known end the chart's hours are the only limit.
  assert.deepEqual(
    interventionMarkers(rows, merged).map((marker) => marker.time),
    [12, 24, 48]
  );
  assert.deepEqual(
    interventionMarkers(rows, merged, Number.POSITIVE_INFINITY).length,
    3
  );
});

test('the last hour of a series, or no limit when it has none', () => {
  assert.equal(lastHourOf([{ time: 1 }, { time: 24 }, { time: 3 }]), 24);
  assert.equal(
    lastHourOf([{ time: 1 }, null, { time: Number.NaN }, { time: '9' }, 7]),
    1
  );
  for (const bad of [undefined, null, 'x', {}, [], [{ other: 1 }]]) {
    assert.equal(lastHourOf(bad), Number.POSITIVE_INFINITY, JSON.stringify(bad));
  }
});

test('a run that ended before the chart starts has no marker at the left edge', () => {
  const rows = meta(OFF_ROW, { ...OFF_ROW, time: 12, mask: 0.5 });
  // A chart of a place that only starts at hour 36, over a run that ended at 24.
  const late = Array.from({ length: 37 }, (_, i) => i + 36);
  assert.deepEqual(interventionMarkers(rows, late, 24), []);
  // A run that is still going when the chart starts keeps its change at the
  // left edge, as before.
  assert.deepEqual(
    interventionMarkers(rows, late, 72).map((marker) => [marker.time, marker.at]),
    [[12, 36]]
  );
  assert.deepEqual(
    interventionMarkers(rows, late).map((marker) => [marker.time, marker.at]),
    [[12, 36]]
  );
  // The run ended exactly where the chart starts: its hour is in the chart.
  assert.equal(interventionMarkers(rows, late, 36).length, 1);
});

test('what is kept of a run needs its interventions field and its last hour', () => {
  const rows = [{ ...OFF_ROW }];
  assert.deepEqual(
    readRunInterventions({
      metadata: { interventions: rows },
      iot: [{ time: 1 }, { time: 24 }]
    }),
    { interventions: rows, until: 24 }
  );
  // The field may hold anything: reading it is the markers' job.
  assert.deepEqual(
    readRunInterventions({ metadata: { interventions: 'x' }, iot: [{ time: 3 }] }),
    { interventions: 'x', until: 3 }
  );
  assert.deepEqual(
    readRunInterventions({ metadata: { interventions: null }, iot: [{ time: 3 }] }),
    { interventions: null, until: 3 }
  );
  // No field, no metadata object, no usable hour, or no object: nothing is
  // kept, so a change is never placed in a run whose length is not known.
  const unusable = [
    null,
    undefined,
    'x',
    7,
    [],
    {},
    { metadata: null, iot: [{ time: 1 }] },
    { metadata: [], iot: [{ time: 1 }] },
    { metadata: {}, iot: [{ time: 1 }] },
    { metadata: { interventions: rows } },
    { metadata: { interventions: rows }, iot: [] },
    { metadata: { interventions: rows }, iot: 'x' },
    { metadata: { interventions: rows }, iot: [{ other: 1 }] },
    { metadata: { interventions: rows }, iot: [{ time: Number.NaN }] }
  ];
  for (const bad of unusable) {
    assert.equal(readRunInterventions(bad), null, JSON.stringify(bad));
  }
});

test('a run that is still being processed is told from one without interventions', () => {
  const rows = [{ ...OFF_ROW }];
  // The metadata is there, the series that say how long the run lasted are not.
  const processing = [
    { metadata: { interventions: rows } },
    { metadata: { interventions: rows }, iot: [] },
    { metadata: { interventions: rows }, iot: 'x' },
    { metadata: { interventions: rows }, iot: [{ other: 1 }] },
    { metadata: { interventions: rows }, iot: [{ time: Number.NaN }] }
  ];
  for (const answer of processing) {
    assert.equal(isStillProcessing(answer), true, JSON.stringify(answer));
    assert.equal(readRunInterventions(answer), null);
  }
  // A finished run, and answers with nothing to wait for.
  const settled = [
    { metadata: { interventions: rows }, iot: [{ time: 1 }, { time: 24 }] },
    { metadata: { interventions: null }, iot: [{ time: 3 }] },
    { metadata: {} },
    { metadata: null },
    { metadata: [] },
    {},
    [],
    null,
    undefined,
    'x',
    7
  ];
  for (const answer of settled) {
    assert.equal(isStillProcessing(answer), false, JSON.stringify(answer));
  }
});

test('a run still being processed is asked for again until its answer says where it ended', async () => {
  const rows = [{ ...OFF_ROW }, { ...OFF_ROW, time: 12, mask: 0.4 }];
  const processing = { metadata: { interventions: rows } };
  const done = { metadata: { interventions: rows }, iot: [{ time: 1 }, { time: 24 }] };
  const sequence = (answers) => {
    const log = { asked: 0, waited: 0 };
    return {
      log,
      // A loop that never ends fails here instead of hanging the tests.
      fetchAnswer: async () => {
        if (log.asked >= 50) throw new Error('asked 50 times');
        return answers[Math.min(log.asked++, answers.length - 1)];
      },
      wait: async () => {
        log.waited += 1;
      }
    };
  };

  // Two answers while it is processed, then the run.
  let run = sequence([processing, processing, done]);
  assert.equal(await waitForRunEnd(run.fetchAnswer, run.wait, 10), done);
  assert.deepEqual(run.log, { asked: 3, waited: 2 });
  assert.deepEqual(readRunInterventions(done), { interventions: rows, until: 24 });

  // A run that is not being processed is not asked for twice, nor waited for.
  for (const answer of [done, { metadata: {} }, {}, null]) {
    run = sequence([answer, done]);
    assert.equal(await waitForRunEnd(run.fetchAnswer, run.wait, 10), answer);
    assert.deepEqual(run.log, { asked: 1, waited: 0 });
  }

  // It gives up after the tries it was given, without waiting after the last.
  run = sequence([processing]);
  assert.equal(await waitForRunEnd(run.fetchAnswer, run.wait, 3), processing);
  assert.deepEqual(run.log, { asked: 3, waited: 2 });
  run = sequence([processing]);
  await waitForRunEnd(run.fetchAnswer, run.wait, 1);
  assert.deepEqual(run.log, { asked: 1, waited: 0 });

  // A failure to ask, or to wait (the selection changed), ends it.
  await assert.rejects(
    waitForRunEnd(
      async () => {
        throw new Error('no answer');
      },
      async () => {},
      5
    ),
    /no answer/
  );
  let asked = 0;
  await assert.rejects(
    waitForRunEnd(
      async () => {
        asked += 1;
        return processing;
      },
      async () => {
        throw new DOMException('Aborted', 'AbortError');
      },
      5
    ),
    { name: 'AbortError' }
  );
  assert.equal(asked, 1);
});

// What the watcher is run against: the answers each run gives in turn (the last
// one repeats), waits that go on only when a test lets them, and a log.
const ROWS = [{ ...OFF_ROW }, { ...OFF_ROW, time: 12, mask: 0.4 }];
const PROCESSING = { metadata: { interventions: ROWS } };
const DONE = { metadata: { interventions: ROWS }, iot: [{ time: 1 }, { time: 24 }] };
const settle = () => new Promise((resolve) => setImmediate(resolve));

function watcherLab(answersById, maxTries = 10) {
  const log = { asked: [], ended: [], failed: [] };
  const waits = [];
  const watcher = createRunWatcher({
    fetchAnswer: async (id, signal) => {
      // A loop that never ends fails here instead of hanging the tests.
      if (log.asked.length >= 200) throw new Error('asked 200 times');
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      log.asked.push(id);
      const times = log.asked.filter((asked) => asked === id).length;
      const answers = answersById[id];
      const answer = answers[Math.min(times - 1, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    wait: (signal) =>
      new Promise((resolve, reject) => {
        waits.push(resolve);
        signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true }
        );
      }),
    maxTries,
    maxFailures: 3,
    maxMs: 5000,
    onEnd: (id, answer) => log.ended.push([id, answer]),
    onError: (id, error) => log.failed.push([id, error])
  });
  // Lets every asker that is waiting go on, then lets the answers arrive.
  const tick = async () => {
    for (const resolve of waits.splice(0)) resolve();
    await settle();
  };
  const timesAsked = (id) => log.asked.filter((asked) => asked === id).length;
  return { watcher, log, waits, tick, timesAsked };
}

test('a run is asked for by one asker at a time, until its answer says where it ended', async () => {
  const lab = watcherLab({ 7: [PROCESSING, PROCESSING, DONE] });
  // Two parts of the page want the same run: one request, not two.
  lab.watcher.watch(7);
  lab.watcher.watch(7);
  await settle();
  assert.deepEqual(lab.log.asked, [7]);
  await lab.tick();
  assert.deepEqual(lab.log.asked, [7, 7]);
  assert.deepEqual(lab.log.ended, []);
  await lab.tick();
  assert.deepEqual(lab.log.asked, [7, 7, 7]);
  assert.deepEqual(lab.log.ended, [[7, DONE]]);
  assert.equal(lab.waits.length, 0, 'nothing is waited for after the end');

  // Once it has ended the run may be watched again.
  lab.watcher.watch(7);
  await settle();
  assert.equal(lab.timesAsked(7), 4);
  assert.equal(lab.log.ended.length, 2);
  lab.watcher.stop();
});

test('a run that is not being processed ends the watch at once', async () => {
  for (const answer of [DONE, { metadata: {} }, {}, null]) {
    const lab = watcherLab({ 3: [answer, PROCESSING] });
    lab.watcher.watch(3);
    await settle();
    assert.deepEqual(lab.log.ended, [[3, answer]]);
    assert.equal(lab.timesAsked(3), 1);
    assert.equal(lab.waits.length, 0);
    lab.watcher.stop();
  }
});

test('the watch gives up after its tries and hands over the last answer', async () => {
  const lab = watcherLab({ 6: [PROCESSING] }, 3);
  lab.watcher.watch(6);
  await settle();
  await lab.tick();
  await lab.tick();
  assert.equal(lab.timesAsked(6), 3);
  assert.deepEqual(lab.log.ended, [[6, PROCESSING]]);
  assert.equal(readRunInterventions(PROCESSING), null);
  // A later wish to know the run starts it again.
  lab.watcher.watch(6);
  await settle();
  assert.equal(lab.timesAsked(6), 4);
  lab.watcher.stop();
});

test('keepOnly and stop cancel askers without a word, and the watcher can be used again', async () => {
  const lab = watcherLab({ 1: [PROCESSING], 2: [PROCESSING] });
  lab.watcher.watch(1);
  lab.watcher.watch(2);
  await settle();
  assert.deepEqual(lab.log.asked, [1, 2]);

  // Run 1 is not on the page any more; run 2 still is.
  lab.watcher.keepOnly([2]);
  await lab.tick();
  await lab.tick();
  assert.equal(lab.timesAsked(1), 1);
  assert.equal(lab.timesAsked(2), 3);

  lab.watcher.stop();
  await lab.tick();
  await lab.tick();
  assert.equal(lab.timesAsked(2), 3);
  assert.deepEqual(lab.log.ended, []);
  assert.deepEqual(lab.log.failed, []);

  lab.watcher.watch(2);
  await settle();
  assert.equal(lab.timesAsked(2), 4);
  lab.watcher.stop();
});

test('what a cancelled asker still receives is not reported, and does not end a newer asker', async () => {
  const pending = [];
  const ended = [];
  const failed = [];
  const watcher = createRunWatcher({
    fetchAnswer: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
    wait: async () => {},
    maxTries: 3,
    maxFailures: 3,
    maxMs: 5000,
    onEnd: (id, answer) => ended.push([id, answer]),
    onError: (id, error) => failed.push([id, error])
  });

  watcher.watch(5); // asker A
  watcher.stop();
  watcher.watch(5); // asker B
  assert.equal(pending.length, 2);
  pending[0].resolve(DONE); // A's answer arrives late
  await settle();
  assert.deepEqual(ended, []);
  watcher.watch(5); // B is still the asker for run 5
  assert.equal(pending.length, 2);
  pending[1].resolve(DONE);
  await settle();
  assert.deepEqual(ended, [[5, DONE]]);

  // The same for a failure that reaches a cancelled asker late.
  watcher.watch(8); // asker C
  watcher.stop();
  watcher.watch(8); // asker D
  pending[2].reject(new Error('late'));
  await settle();
  assert.deepEqual(failed, []);
  watcher.watch(8);
  assert.equal(pending.length, 4);
  watcher.stop();
});

test('a run whose answer in hand is that of a run being processed is first asked for after the wait', async () => {
  const lab = watcherLab({ 7: [DONE] });
  lab.watcher.watch(7, PROCESSING);
  await settle();
  // The answer in hand is the first ask: no request yet, one wait.
  assert.deepEqual(lab.log.asked, []);
  assert.equal(lab.waits.length, 1);
  await lab.tick();
  assert.deepEqual(lab.log.asked, [7]);
  assert.deepEqual(lab.log.ended, [[7, DONE]]);

  // An answer in hand that says where the run ended ends the watch with no request.
  lab.watcher.watch(8, DONE);
  await settle();
  assert.equal(lab.timesAsked(8), 0);
  assert.deepEqual(lab.log.ended[1], [8, DONE]);
  lab.watcher.stop();
});

test('cancel stops the asker of one run and nothing else', async () => {
  const lab = watcherLab({ 1: [PROCESSING], 2: [PROCESSING] });
  lab.watcher.watch(1);
  lab.watcher.watch(2);
  await settle();
  lab.watcher.cancel(1);
  lab.watcher.cancel(1); // nothing left to cancel
  lab.watcher.cancel(99); // never watched
  await lab.tick();
  assert.equal(lab.timesAsked(1), 1);
  assert.equal(lab.timesAsked(2), 2);
  assert.deepEqual(lab.log.ended, []);
  assert.deepEqual(lab.log.failed, []);
  lab.watcher.watch(1); // and it can be watched again
  await settle();
  assert.equal(lab.timesAsked(1), 2);
  lab.watcher.stop();
});

test('a failed ask is asked again after the wait, up to the failures in a row it is given', async () => {
  // Two failures, then the run.
  let lab = watcherLab({ 4: [new Error('a'), new Error('b'), DONE] });
  lab.watcher.watch(4);
  await settle();
  assert.equal(lab.timesAsked(4), 1);
  assert.deepEqual(lab.log.failed, []);
  await lab.tick();
  await lab.tick();
  assert.equal(lab.timesAsked(4), 3);
  assert.deepEqual(lab.log.ended, [[4, DONE]]);
  assert.deepEqual(lab.log.failed, []);
  lab.watcher.stop();

  // Three in a row: reported once, with the last failure, and no wait after it.
  lab = watcherLab({ 5: [new Error('a'), new Error('b'), new Error('c'), DONE] });
  lab.watcher.watch(5);
  await settle();
  await lab.tick();
  await lab.tick();
  assert.equal(lab.timesAsked(5), 3);
  assert.equal(lab.log.failed.length, 1);
  assert.match(String(lab.log.failed[0][1]), /c/);
  assert.equal(lab.waits.length, 0);
  assert.deepEqual(lab.log.ended, []);
  // The run can be watched again, and is asked for afresh.
  lab.watcher.watch(5);
  await settle();
  assert.equal(lab.timesAsked(5), 4);
  assert.deepEqual(lab.log.ended, [[5, DONE]]);
  lab.watcher.stop();

  // Failures that are not in a row do not add up.
  lab = watcherLab({
    6: [new Error('a'), PROCESSING, new Error('b'), PROCESSING, new Error('c'), DONE]
  });
  lab.watcher.watch(6);
  await settle();
  for (let i = 0; i < 6; i += 1) await lab.tick();
  assert.deepEqual(lab.log.ended, [[6, DONE]]);
  assert.deepEqual(lab.log.failed, []);
  lab.watcher.stop();

  // A failure that comes after the asker was cancelled is not asked again.
  lab = watcherLab({ 9: [new Error('a'), DONE] });
  lab.watcher.watch(9);
  await settle();
  lab.watcher.cancel(9);
  await lab.tick();
  assert.equal(lab.timesAsked(9), 1);
  assert.deepEqual(lab.log.failed, []);
});

test('an asker is given up after its time, whatever its request is doing, and not before', async (t) => {
  const failed = [];
  const ended = [];
  let cancelled = 0;
  const watcher = createRunWatcher({
    // A request that never answers, as one that waits for a run to be ready.
    fetchAnswer: (_id, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            cancelled += 1;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      }),
    wait: async () => {},
    maxTries: 3,
    maxFailures: 3,
    maxMs: 30,
    onEnd: (id, answer) => ended.push([id, answer]),
    onError: (id, error) => failed.push([id, error])
  });
  t.after(() => watcher.stop());
  watcher.watch(9);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(failed, [], 'not given up before its time');
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(failed.length, 1);
  assert.match(String(failed[0][1].message), /Gave up asking for run 9/);
  assert.deepEqual(ended, []);
  assert.equal(cancelled, 1, 'its request was cancelled');
  // It can be watched again, and stop is silent.
  watcher.watch(9);
  watcher.stop();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(failed.length, 1);
  assert.equal(cancelled, 2);

  // An asker that ended in time leaves nothing behind that gives up later.
  const quick = createRunWatcher({
    fetchAnswer: async () => DONE,
    wait: async () => {},
    maxTries: 3,
    maxFailures: 3,
    maxMs: 30,
    onEnd: (id, answer) => ended.push([id, answer]),
    onError: (id, error) => failed.push([id, error])
  });
  quick.watch(3);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(ended, [[3, DONE]]);
  assert.equal(failed.length, 1);
});

test('a share that is neither nothing nor everyone is not written as either', () => {
  const markers = interventionMarkers(
    meta(OFF_ROW, {
      ...OFF_ROW,
      time: 5,
      mask: 0.9999,
      vaccine: 0.0001,
      selfiso: 0.9995,
      lockdown: 1,
      capacity: 0.999
    }),
    HOURS
  );
  assert.equal(
    markers[0].text,
    'Mask >99.9%, Vaccine <0.1%, Self-isolation >99.9%, Lockdown 100%, Capacity ×0.999'
  );
  // Values that round normally are unchanged.
  assert.equal(
    interventionMarkers(
      meta(OFF_ROW, { ...OFF_ROW, time: 5, mask: 0.999, vaccine: 0.001 }),
      HOURS
    )[0].text,
    'Mask 99.9%, Vaccine 0.1%'
  );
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

test('with an unreadable row, a later row is not moved back to the start', () => {
  // The unreadable row may be the one the run started with.
  assert.deepEqual(
    interventionMarkers(
      meta({ ...OFF_ROW, time: 'zero' }, { ...OFF_ROW, time: 12, mask: 0.8 }),
      HOURS
    ),
    []
  );
  // With every row readable the first one does apply from the start.
  assert.deepEqual(
    interventionMarkers(meta({ ...OFF_ROW, time: 12, mask: 0.8 }), HOURS).map(
      (marker) => [marker.time, marker.text]
    ),
    [[0, 'Mask 80%']]
  );
});
