import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  FILTER_FROM,
  countOf,
  describeCreated,
  describeRunCount,
  describeZone,
  emptyListMessage,
  emptyZoneCount,
  filterZones,
  parseZoneList,
  visibleZones,
  zoneHref
} = await import('./scenario-zones.ts');

const zone = (id, over = {}) => ({
  id,
  name: `Zone ${id}`,
  size: 1000,
  lengthHours: 720,
  ready: true,
  createdAt: '2026-09-22T18:25:29.226Z',
  ...over
});

// ------------------------------------------------------------------ reading

test('the site\'s list is read in the order it is sent', () => {
  const zones = parseZoneList({
    data: [
      { id: 74, name: 'Barnsdall, OK', size: 44960, length: 720, ready: true, created_at: '2026-11-26T19:50:31.476Z' },
      { id: 2, name: 'Baltimore, MD', size: 7280, length: 360, ready: false, created_at: '2026-03-20T00:00:00.000Z' }
    ]
  });
  assert.deepEqual(zones, [
    { id: 74, name: 'Barnsdall, OK', size: 44960, lengthHours: 720, ready: true, createdAt: '2026-11-26T19:50:31.476Z' },
    { id: 2, name: 'Baltimore, MD', size: 7280, lengthHours: 360, ready: false, createdAt: '2026-03-20T00:00:00.000Z' }
  ]);
});

test('entries without a usable id are left out, a repeated zone is kept once', () => {
  const zones = parseZoneList({
    data: [
      { id: 5, name: 'A' },
      { id: 5, name: 'again' },
      { id: 0, name: 'zero' },
      { id: -3, name: 'negative' },
      { id: 1.5, name: 'fraction' },
      { id: '9', name: 'string id' },
      { name: 'no id' },
      null,
      42,
      'x',
      [],
      { id: 8, name: '  padded  ' }
    ]
  });
  assert.deepEqual(zones.map((z) => [z.id, z.name]), [[5, 'A'], [8, 'padded']]);
});

test('a zone with no usable name is kept, called by its number', () => {
  // Its saved runs must not vanish with its name.
  const zones = parseZoneList({
    data: [{ id: 6, name: '   ' }, { id: 7 }, { id: 9, name: 12 }, { id: 10, name: null }]
  });
  assert.deepEqual(zones.map((z) => [z.id, z.name]), [
    [6, 'Zone 6'],
    [7, 'Zone 7'],
    [9, 'Zone 9'],
    [10, 'Zone 10']
  ]);
});

test('what the site does not say is null, and only ready true counts as ready', () => {
  const [z] = parseZoneList({
    data: [{ id: 3, name: 'Z', size: 'big', length: -4, ready: 'yes', created_at: 7 }]
  });
  assert.equal(z.size, null);
  assert.equal(z.lengthHours, null);
  assert.equal(z.ready, false);
  assert.equal(z.createdAt, null);
  const [w] = parseZoneList({ data: [{ id: 3, name: 'Z', size: 0, length: 0, ready: true }] });
  assert.equal(w.size, null);
  assert.equal(w.lengthHours, null);
  assert.equal(w.ready, true);
});

test('a body that is not a list gives no zones, never an error or a crash', () => {
  for (const body of [null, undefined, 'x', 3, [], {}, { data: {} }, { data: null }, { data: 'x' }]) {
    assert.deepEqual(parseZoneList(body), []);
  }
});

// ----------------------------------------------------------------- filtering

test('the filter matches part of a name in any case, or a whole number', () => {
  const zones = [zone(70, { name: 'Barnsdall, OK' }), zone(7, { name: 'Baltimore, MD' }), zone(28, { name: 'Rochester, MN' })];
  assert.deepEqual(filterZones(zones, 'BARN').map((z) => z.id), [70]);
  assert.deepEqual(filterZones(zones, 'ba').map((z) => z.id), [70, 7]);
  assert.deepEqual(filterZones(zones, '  mn ').map((z) => z.id), [28]);
  assert.deepEqual(filterZones(zones, '7').map((z) => z.id), [7]);
  assert.deepEqual(filterZones(zones, '70').map((z) => z.id), [70]);
  // The number as it is shown in the list.
  assert.deepEqual(filterZones(zones, '#7').map((z) => z.id), [7]);
  assert.deepEqual(filterZones(zones, '# 70').map((z) => z.id), [70]);
  assert.deepEqual(filterZones(zones, '#').map((z) => z.id), [70, 7, 28]);
  assert.deepEqual(filterZones(zones, 'nothing'), []);
  assert.deepEqual(filterZones(zones, '').map((z) => z.id), [70, 7, 28]);
  assert.deepEqual(filterZones(zones, '   ').map((z) => z.id), [70, 7, 28]);
});

test('the filter returns a copy and keeps the order', () => {
  const zones = [zone(3), zone(1), zone(2)];
  const all = filterZones(zones, '');
  assert.notEqual(all, zones);
  assert.deepEqual(all.map((z) => z.id), [3, 1, 2]);
});

// ------------------------------------------------------------- what is shown

test('a zone is listed once counted, never before, so the list does not jump', () => {
  const zones = [zone(1), zone(2), zone(3), zone(4), zone(5, { ready: false })];
  const counts = { 1: 3, 2: 0, 4: 'error' };
  // Zone 3 is still being counted: not listed yet. Zone 2 has none: hidden.
  assert.deepEqual(visibleZones(zones, counts, false).map((z) => z.id), [1, 4]);
  assert.deepEqual(visibleZones(zones, counts, true).map((z) => z.id), [1, 2, 4, 5]);
  assert.equal(emptyZoneCount(zones, counts), 2); // zone 2 counted 0, zone 5 is not ready
  // Once zone 3 is counted it appears; nothing already listed goes away.
  const later = { ...counts, 3: 7 };
  assert.deepEqual(visibleZones(zones, later, false).map((z) => z.id), [1, 3, 4]);
});

test('a zone that was listed stays listed as more counts arrive (random orders)', () => {
  let state = 77;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let round = 0; round < 100; round += 1) {
    const zones = Array.from({ length: 12 }, (_, i) => zone(i + 1, { ready: next() < 0.8 }));
    const order = zones.map((z) => z.id).sort(() => next() - 0.5);
    const counts = {};
    let listed = new Set();
    for (const id of order) {
      counts[id] = next() < 0.3 ? 'error' : Math.floor(next() * 4);
      const now = new Set(visibleZones(zones, counts, false).map((z) => z.id));
      for (const was of listed) assert.ok(now.has(was), `zone ${was} vanished`);
      listed = now;
    }
  }
});

test('a zone that is not ready has no runs, whatever the counts say', () => {
  const notReady = zone(9, { ready: false });
  assert.equal(countOf(notReady, {}), 0);
  assert.equal(countOf(notReady, { 9: 5 }), 0);
  assert.equal(countOf(zone(9), {}), undefined);
  assert.equal(countOf(zone(9), { 9: 5 }), 5);
  assert.equal(countOf(zone(9), { 9: 'error' }), 'error');
});

test('counts are put in words', () => {
  assert.equal(describeRunCount(undefined), 'Counting...');
  assert.equal(describeRunCount('error'), 'Could not count the runs');
  assert.equal(describeRunCount(0), 'No saved runs');
  assert.equal(describeRunCount(1), '1 saved run');
  assert.equal(describeRunCount(20), '20 saved runs');
  assert.equal(describeRunCount(1234), '1,234 saved runs');
});

test('a zone is described by what the site says of it', () => {
  assert.equal(describeZone(zone(1, { size: 54042, lengthHours: 720 })), 'Size 54,042 · 30 days');
  assert.equal(describeZone(zone(1, { size: null })), '30 days');
  assert.equal(describeZone(zone(1, { lengthHours: null })), 'Size 1,000');
  assert.equal(describeZone(zone(1, { size: null, lengthHours: null })), '');
  assert.equal(describeZone(zone(1, { lengthHours: 84 })), 'Size 1,000 · 84 hours');
});

test('the date a zone was created is in UTC, or nothing', () => {
  assert.equal(describeCreated('2026-09-22T18:25:29.226Z'), 'created 9/22/2026');
  // Just before midnight UTC stays on its UTC day whatever the browser's zone.
  assert.equal(describeCreated('2026-09-22T23:59:59.000Z'), 'created 9/22/2026');
  assert.equal(describeCreated(null), '');
  assert.equal(describeCreated('not a date'), '');
});

test('the created date is the UTC day even when the browser is far ahead of UTC', () => {
  const before = process.env.TZ;
  process.env.TZ = 'Pacific/Kiritimati'; // UTC+14: this instant is already 9/23 there
  try {
    assert.equal(describeCreated('2026-09-22T23:59:59.000Z'), 'created 9/22/2026');
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('a time without a zone is the UTC day too, wherever the browser is', () => {
  const before = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.equal(describeCreated('2026-09-22T23:30:00'), 'created 9/22/2026');
    assert.equal(describeCreated('2026-09-22T23:30:00.000'), 'created 9/22/2026');
    assert.equal(describeCreated('2026-09-22T23:30:00+00:00'), 'created 9/22/2026');
    assert.equal(describeCreated('2026-09-22'), 'created 9/22/2026');
    // A stated offset is honoured: 23:30 at UTC-5 is the next UTC day.
    assert.equal(describeCreated('2026-09-22T23:30:00-05:00'), 'created 9/23/2026');
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('a zone\'s page address', () => {
  assert.equal(zoneHref(70), '/simulator/scenarios?zone=70');
});

test('the filter box is for lists longer than eight zones', () => {
  assert.equal(FILTER_FROM, 8);
});

// ---------------------------------------------------------- random (seeded)

test('whatever the site sends, parsing never throws and every zone is usable (300 random lists)', () => {
  let state = 12345;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const junk = [null, undefined, NaN, Infinity, -1, 0, 1, 2.5, 'x', '', {}, [], true];
  const pick = () => junk[Math.floor(next() * junk.length)];
  for (let round = 0; round < 300; round += 1) {
    const data = Array.from({ length: Math.floor(next() * 12) }, (_, i) => ({
      id: next() < 0.8 ? i + 1 : pick(),
      name: next() < 0.8 ? `Zone ${i}` : pick(),
      size: next() < 0.5 ? 1000 : pick(),
      length: next() < 0.5 ? 720 : pick(),
      ready: next() < 0.5 ? true : pick(),
      created_at: next() < 0.5 ? '2026-01-01T00:00:00Z' : pick()
    }));
    const zones = parseZoneList({ data: next() < 0.9 ? data : pick() });
    const ids = new Set();
    for (const z of zones) {
      assert.ok(Number.isSafeInteger(z.id) && z.id > 0);
      assert.ok(typeof z.name === 'string' && z.name !== '');
      assert.ok(!ids.has(z.id));
      ids.add(z.id);
      assert.ok(z.size === null || (Number.isSafeInteger(z.size) && z.size > 0));
      assert.ok(z.lengthHours === null || (Number.isFinite(z.lengthHours) && z.lengthHours > 0));
      assert.equal(typeof z.ready, 'boolean');
      assert.doesNotThrow(() => describeZone(z));
      assert.doesNotThrow(() => describeCreated(z.createdAt));
    }
    assert.doesNotThrow(() => visibleZones(zones, {}, false));
    assert.doesNotThrow(() => filterZones(zones, 'zone'));
  }
});

test('an empty list does not say that nothing matches when something does', () => {
  const zones = [zone(1, { name: 'Zone 9' }), zone(2, { name: 'Other' })];
  const match = filterZones(zones, 'zone 9');
  const say = (counts, query) =>
    emptyListMessage(zones, query ? match : zones, counts, query);
  // The matching zone is still being counted.
  assert.equal(say({}, 'zone 9'), 'Counting the saved runs...');
  assert.equal(say({ 2: 3 }, 'zone 9'), 'Counting the saved runs...');
  // It has no saved runs, so it is hidden.
  assert.equal(say({ 1: 0, 2: 3 }, 'zone 9'), 'No matching zone has saved runs.');
  assert.equal(say({ 1: 0, 2: 0 }, ''), 'No zone has saved runs yet.');
  assert.equal(say({ 1: 0 }, ''), 'Counting the saved runs...');
  assert.equal(emptyListMessage(zones, [], {}, 'xyz'), 'No zone matches.');
  assert.equal(emptyListMessage([], [], {}, ''), 'The site lists no zones.');
});
