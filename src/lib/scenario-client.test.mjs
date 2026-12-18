import assert from 'node:assert/strict';
import { test } from 'node:test';

const { createLimiter, fetchRunChart, fetchSavedRuns, fetchZoneInfo, fetchZoneList, runWithLimit } =
  await import('./scenario-client.ts');

function reply(status, body, { badJson = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (badJson) throw new SyntaxError('bad json');
      return body;
    }
  };
}

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

// -------------------------------------------------------------------- list

test('the run list is read in the order the site gives it', async () => {
  const f = fakeFetch(() =>
    reply(200, {
      data: [
        { sim_id: 12, name: 'Untitled Run', created_at: '2026-09-29T10:00:00Z' },
        { sim_id: 7, name: 'High Infectivity', created_at: '2026-04-27T10:00:00Z' }
      ]
    })
  );
  const runs = await fetchSavedRuns(70, undefined, f, 'https://x.test');
  assert.deepEqual(runs, [
    { simId: 12, name: 'Untitled Run', createdAt: '2026-09-29T10:00:00Z' },
    { simId: 7, name: 'High Infectivity', createdAt: '2026-04-27T10:00:00Z' }
  ]);
  assert.equal(f.calls[0].url, 'https://x.test/api/simdata/cache/70');
});

test('entries that are not runs are left out and a repeated run is kept once', async () => {
  const f = fakeFetch(() =>
    reply(200, {
      data: [
        { sim_id: 3, name: 'a', created_at: 'x' },
        { sim_id: 3, name: 'again', created_at: 'x' },
        { sim_id: 0, name: 'zero' },
        { sim_id: -4, name: 'negative' },
        { sim_id: 1.5, name: 'fraction' },
        { sim_id: '9', name: 'string' },
        { name: 'no id' },
        null,
        7,
        { sim_id: 4 }
      ]
    })
  );
  const runs = await fetchSavedRuns(1, undefined, f);
  assert.deepEqual(runs, [
    { simId: 3, name: 'a', createdAt: 'x' },
    { simId: 4, name: '', createdAt: null }
  ]);
});

test('a zone that does not exist says so with the site\'s own words', async () => {
  const f = fakeFetch(() =>
    reply(404, { message: 'Could not find convenience zone #99' })
  );
  await assert.rejects(fetchSavedRuns(99, undefined, f), /Could not find convenience zone #99/);
});

test('a list that is not a list is an error, not an empty zone', async () => {
  for (const body of [{}, { data: {} }, { data: null }, null, [], 'x']) {
    await assert.rejects(
      fetchSavedRuns(1, undefined, fakeFetch(() => reply(200, body))),
      /unexpected form/
    );
  }
  await assert.rejects(
    fetchSavedRuns(1, undefined, fakeFetch(() => reply(200, null, { badJson: true }))),
    /unexpected form/
  );
  await assert.rejects(
    fetchSavedRuns(1, undefined, fakeFetch(() => reply(500, null, { badJson: true }))),
    /status 500/
  );
});

test('an empty list is an empty zone', async () => {
  assert.deepEqual(
    await fetchSavedRuns(1, undefined, fakeFetch(() => reply(200, { data: [] }))),
    []
  );
});

// -------------------------------------------------------------------- zone

test('the zone name and size are read, and anything odd gives null', async () => {
  assert.deepEqual(
    await fetchZoneInfo(70, undefined, fakeFetch(() => reply(200, { data: { name: 'Barnsdall, OK', size: 54042 } }))),
    { name: 'Barnsdall, OK', size: 54042 }
  );
  assert.deepEqual(
    await fetchZoneInfo(70, undefined, fakeFetch(() => reply(200, { data: { name: 'Z', size: 'big' } }))),
    { name: 'Z', size: null }
  );
  for (const handler of [
    () => reply(404, { message: 'no' }),
    () => reply(200, { data: { name: '  ' } }),
    () => reply(200, { data: null }),
    () => reply(200, null, { badJson: true }),
    () => {
      throw new TypeError('network');
    }
  ]) {
    assert.equal(await fetchZoneInfo(70, undefined, fakeFetch(handler)), null);
  }
});

test('a zone of size zero has no size', async () => {
  assert.deepEqual(
    await fetchZoneInfo(70, undefined, fakeFetch(() => reply(200, { data: { name: 'Z', size: 0 } }))),
    { name: 'Z', size: null }
  );
});

test('the abort signal is passed to every request', async () => {
  const controller = new AbortController();
  const f = fakeFetch((url) =>
    url.includes('/cache/')
      ? reply(200, { data: [] })
      : url.includes('/convenience-zones/')
        ? reply(200, { data: { name: 'Z', size: 5 } })
        : reply(200, { data: { iot: [], states: [] } })
  );
  await fetchSavedRuns(1, controller.signal, f);
  await fetchZoneInfo(1, controller.signal, f);
  await fetchRunChart(1, controller.signal, f);
  assert.equal(f.calls.length, 3);
  for (const call of f.calls) {
    assert.equal(call.init.signal, controller.signal);
  }
});

test('an abort is not swallowed as "no zone info"', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchZoneInfo(
      70,
      controller.signal,
      fakeFetch(() => {
        throw new DOMException('Aborted', 'AbortError');
      })
    ),
    /Aborted/
  );
});

// -------------------------------------------------------------------- chart

test('a run\'s chart data is returned as the site sent it', async () => {
  const f = fakeFetch(() => reply(200, { data: { iot: [], states: [] } }));
  assert.deepEqual(await fetchRunChart(194, undefined, f, 'https://x.test'), {
    kind: 'chart',
    chart: { iot: [], states: [] }
  });
  assert.equal(f.calls[0].url, 'https://x.test/api/simdata/194/chartdata');
  assert.equal(f.calls[0].init.cache, 'no-store');
});

test('a run still being processed is reported, not waited for', async () => {
  assert.deepEqual(
    await fetchRunChart(1, undefined, fakeFetch(() => reply(202, { processing: true }))),
    { kind: 'processing' }
  );
});

test('a failed or empty answer is an error', async () => {
  await assert.rejects(
    fetchRunChart(1, undefined, fakeFetch(() => reply(404, { message: 'Could not find simdata #1' }))),
    /Could not find simdata #1/
  );
  await assert.rejects(
    fetchRunChart(1, undefined, fakeFetch(() => reply(500, null, { badJson: true }))),
    /status 500/
  );
  await assert.rejects(
    fetchRunChart(1, undefined, fakeFetch(() => reply(200, {}))),
    /unexpected form/
  );
  await assert.rejects(
    fetchRunChart(1, undefined, fakeFetch(() => reply(200, { data: null }))),
    /unexpected form/
  );
});

// ------------------------------------------------------------- the limiter

test('never more than `limit` workers at a time, every item once, in order', async () => {
  let active = 0;
  let peak = 0;
  const started = [];
  await runWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    started.push(item);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
  });
  assert.equal(peak, 3);
  assert.deepEqual(started, [1, 2, 3, 4, 5, 6, 7]);
});

test('an aborted signal stops new items from starting', async () => {
  const controller = new AbortController();
  const started = [];
  await runWithLimit(
    [1, 2, 3, 4, 5, 6],
    2,
    async (item) => {
      started.push(item);
      if (item === 2) controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 5));
    },
    controller.signal
  );
  assert.ok(started.length < 6);
  assert.ok(started.includes(1) && started.includes(2));
});

test('a worker that throws does not stop the others', async () => {
  const done = [];
  await runWithLimit([1, 2, 3, 4], 2, async (item) => {
    if (item === 2) throw new Error('boom');
    done.push(item);
  });
  assert.deepEqual(done.sort(), [1, 3, 4]);
});

test('no items, or a limit of zero, still finishes', async () => {
  await runWithLimit([], 4, async () => {
    throw new Error('never');
  });
  const done = [];
  await runWithLimit([1, 2], 0, async (item) => {
    done.push(item);
  });
  assert.deepEqual(done, [1, 2]);
});

test('several batches through one limiter never exceed the limit together', async () => {
  const run = createLimiter(4);
  let active = 0;
  let peak = 0;
  const started = [];
  const worker = async (item) => {
    started.push(item);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
  };
  // A second batch handed in while the first is still going (Show more).
  const first = run([1, 2, 3, 4, 5, 6, 7, 8], worker);
  const second = run([11, 12, 13, 14, 15, 16], worker);
  await Promise.all([first, second]);
  assert.equal(peak, 4);
  assert.equal(started.length, 14);
  assert.deepEqual(started.slice(0, 8), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('an aborted batch skips what is still waiting and the limiter stays usable', async () => {
  const run = createLimiter(2);
  const controller = new AbortController();
  const started = [];
  const slow = async (item) => {
    started.push(item);
    if (item === 2) controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  await run([1, 2, 3, 4, 5, 6], slow, controller.signal);
  assert.ok(started.length < 6);
  // The slots were given back: a later batch (another signal) runs fully.
  const later = [];
  await run([7, 8, 9], async (item) => {
    later.push(item);
  });
  assert.deepEqual(later, [7, 8, 9]);
});

test('an empty batch finishes at once and a limit that is not a number means one', async () => {
  const run = createLimiter(NaN);
  await run([], async () => {
    throw new Error('never');
  });
  let active = 0;
  let peak = 0;
  await run([1, 2, 3], async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active -= 1;
  });
  assert.equal(peak, 1);
});

// ----------------------------------------------------------------- zone list

test('the zone list is read from the public list and parsed', async () => {
  const f = fakeFetch(() =>
    reply(200, {
      data: [
        { id: 74, name: 'Barnsdall, OK', size: 44960, length: 720, ready: true, created_at: '2026-11-26T19:50:31.476Z' },
        { id: 0, name: 'not a zone' }
      ]
    })
  );
  const zones = await fetchZoneList(undefined, f, 'https://x.test');
  assert.equal(zones.length, 1);
  assert.equal(zones[0].id, 74);
  assert.equal(f.calls[0].url, 'https://x.test/api/convenience-zones?all=true');
  assert.equal(f.calls[0].init.cache, 'no-store');
});

test('an empty site is an empty list, a body that is not a list is an error', async () => {
  assert.deepEqual(await fetchZoneList(undefined, fakeFetch(() => reply(200, { data: [] }))), []);
  for (const body of [{}, { data: {} }, { data: null }, null, [], 'x']) {
    await assert.rejects(
      fetchZoneList(undefined, fakeFetch(() => reply(200, body))),
      /unexpected form/
    );
  }
  await assert.rejects(
    fetchZoneList(undefined, fakeFetch(() => reply(500, { message: 'database down' }))),
    /database down/
  );
  await assert.rejects(
    fetchZoneList(undefined, fakeFetch(() => reply(503, null, { badJson: true }))),
    /status 503/
  );
});

test('the abort signal is passed to the zone list request', async () => {
  const controller = new AbortController();
  const f = fakeFetch(() => reply(200, { data: [] }));
  await fetchZoneList(controller.signal, f);
  assert.equal(f.calls[0].init.signal, controller.signal);
});

// ----------------------------------------------------- the second review's findings

test('an abort while the body is being read is an abort, not "unexpected form"', async () => {
  const controller = new AbortController();
  const f = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    }
  });
  await assert.rejects(fetchZoneList(controller.signal, f), (error) => error.name === 'AbortError');
  const g = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    }
  });
  await assert.rejects(fetchSavedRuns(1, controller.signal, g), (error) => error.name === 'AbortError');
  await assert.rejects(fetchRunChart(1, controller.signal, g), (error) => error.name === 'AbortError');
  // Without an abort a body that is not JSON is still "not JSON".
  const bad = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } });
  await assert.rejects(fetchZoneList(undefined, bad), /unexpected form/);
});

test('a very long queue that is cancelled does not overflow the stack', async () => {
  const run = createLimiter(4);
  const controller = new AbortController();
  controller.abort();
  let called = 0;
  const items = Array.from({ length: 50000 }, (_, i) => i);
  await run(items, async () => {
    called += 1;
  }, controller.signal);
  assert.equal(called, 0);
  // The limiter is still usable afterwards.
  const done = [];
  await run([1, 2, 3], async (n) => {
    done.push(n);
  });
  assert.deepEqual(done, [1, 2, 3]);
});

test('cancelling part-way through a long queue skips the rest without recursion', async () => {
  const run = createLimiter(2);
  const controller = new AbortController();
  let started = 0;
  await run(
    Array.from({ length: 30000 }, (_, i) => i),
    async () => {
      started += 1;
      if (started === 3) controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 1));
    },
    controller.signal
  );
  assert.ok(started >= 3 && started < 30000);
});

test('a failed run read does not repeat the run number the page prints', async () => {
  for (const [status, body] of [[500, {}], [200, {}]]) {
    const failed = fakeFetch(() => reply(status, body));
    await assert.rejects(fetchRunChart(4321, undefined, failed), (error) => {
      assert.ok(!error.message.includes('4321'), error.message);
      return true;
    });
  }
});
