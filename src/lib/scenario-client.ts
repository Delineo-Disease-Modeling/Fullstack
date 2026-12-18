// What "Compare saved runs" reads from the site: the list of a zone's saved
// runs, the zone's name, and one run's chart data. Everything is an existing
// public GET: `/api/simdata/cache/{zone}` (the list behind "Visit a Previous
// Run"), `/api/convenience-zones/{zone}` and `/api/simdata/{id}/chartdata`
// (about 180 KB per run; the map manifest is about 5 MB and is not used). The
// bodies come over the network, so they are checked before anything is built
// from them. `fetchImpl` and `origin` are parameters so node can run the same
// code against the public site in a test or a check.

import { parseZoneList, type ZoneEntry } from './scenario-zones.ts';
import type { SavedRun } from './scenario-runs.ts';

type FetchLike = (
  input: string,
  init?: { cache?: 'no-store'; signal?: AbortSignal }
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export type ZoneInfo = { name: string; size: number | null };

export type RunChart =
  | { kind: 'chart'; chart: unknown }
  | { kind: 'processing' };

// The body of a response as JSON, or null when it is not JSON. A read that
// fails because the request was aborted is the abort, not "not JSON".
async function readJson(
  response: { json: () => Promise<unknown> },
  signal?: AbortSignal
): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function messageOf(payload: unknown): string | null {
  const record = asRecord(payload);
  if (!record) return null;
  for (const key of ['message', 'error']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

/**
 * The saved runs of a zone, newest first as the site lists them. An entry that
 * is not a run (no whole positive `sim_id`) is left out; a run listed twice is
 * kept once. Unsaved runs are not in this list.
 */
export async function fetchSavedRuns(
  zoneId: number,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  origin = ''
): Promise<SavedRun[]> {
  const response = await fetchImpl(`${origin}/api/simdata/cache/${zoneId}`, {
    cache: 'no-store',
    signal
  });
  const payload = await readJson(response, signal);
  if (!response.ok) {
    throw new Error(
      messageOf(payload) ??
        `Could not load the runs of zone ${zoneId} (status ${response.status}).`
    );
  }
  const data = asRecord(payload)?.data;
  if (!Array.isArray(data)) {
    throw new Error(`The runs of zone ${zoneId} came back in an unexpected form.`);
  }
  const runs: SavedRun[] = [];
  const seen = new Set<number>();
  for (const entry of Array.from(data)) {
    const record = asRecord(entry);
    const id = record?.sim_id;
    if (
      !record ||
      typeof id !== 'number' ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    runs.push({
      simId: id,
      name: typeof record.name === 'string' ? record.name : '',
      createdAt: typeof record.created_at === 'string' ? record.created_at : null
    });
  }
  return runs;
}

/**
 * Every zone the site lists publicly, newest first. An entry that is not a zone
 * is left out (see parseZoneList); a body that is not a list is an error, not an
 * empty site.
 */
export async function fetchZoneList(
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  origin = ''
): Promise<ZoneEntry[]> {
  const response = await fetchImpl(`${origin}/api/convenience-zones?all=true`, {
    cache: 'no-store',
    signal
  });
  const payload = await readJson(response, signal);
  if (!response.ok) {
    throw new Error(
      messageOf(payload) ??
        `Could not load the zones (status ${response.status}).`
    );
  }
  if (!Array.isArray(asRecord(payload)?.data)) {
    throw new Error('The zones came back in an unexpected form.');
  }
  return parseZoneList(payload);
}

/** The zone's name and size, or null when the site does not say (best effort). */
export async function fetchZoneInfo(
  zoneId: number,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  origin = ''
): Promise<ZoneInfo | null> {
  try {
    const response = await fetchImpl(`${origin}/api/convenience-zones/${zoneId}`, {
      cache: 'no-store',
      signal
    });
    if (!response.ok) return null;
    const zone = asRecord(asRecord(await response.json())?.data);
    if (!zone || typeof zone.name !== 'string' || zone.name.trim() === '') {
      return null;
    }
    const size = zone.size;
    return {
      name: zone.name,
      size:
        typeof size === 'number' && Number.isSafeInteger(size) && size > 0
          ? size
          : null
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

/** One run's chart data; a run still being processed is said so, not waited for. */
export async function fetchRunChart(
  simId: number,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  origin = ''
): Promise<RunChart> {
  const response = await fetchImpl(`${origin}/api/simdata/${simId}/chartdata`, {
    cache: 'no-store',
    signal
  });
  if (response.status === 202) {
    return { kind: 'processing' };
  }
  const payload = await readJson(response, signal);
  // The page prints these after "Run <number>:", so they do not repeat it.
  if (!response.ok) {
    throw new Error(
      messageOf(payload) ?? `It could not be loaded (status ${response.status}).`
    );
  }
  const data = asRecord(payload)?.data;
  if (data === undefined || data === null) {
    throw new Error('Its data came back in an unexpected form.');
  }
  return { kind: 'chart', chart: data };
}

/**
 * A limiter shared by every call: however many batches of items are handed to
 * `run`, at most `limit` workers are going at once, and items start in the
 * order they were handed in. Once `signal` aborts, the items still waiting are
 * skipped (the ones already going finish). A worker handles its own errors; one
 * that throws is skipped so the rest still run.
 */
export function createLimiter(limit: number) {
  const max = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 1));
  let active = 0;
  const waiting: (() => void)[] = [];
  // Starting an item that is skipped (its batch was aborted) finishes it at
  // once, which pumps again: the guard keeps that a loop, not a recursion that
  // could overflow the stack on a long queue.
  let pumping = false;
  const pump = () => {
    if (pumping) return;
    pumping = true;
    try {
      while (active < max && waiting.length > 0) {
        const start = waiting.shift();
        active += 1;
        start?.();
      }
    } finally {
      pumping = false;
    }
  };
  return function run<T>(
    items: readonly T[],
    worker: (item: T) => Promise<void>,
    signal?: AbortSignal
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      let remaining = items.length;
      if (remaining === 0) {
        resolve();
        return;
      }
      for (const item of items) {
        waiting.push(() => {
          const done = () => {
            active -= 1;
            remaining -= 1;
            if (remaining === 0) resolve();
            pump();
          };
          if (signal?.aborted) {
            done();
            return;
          }
          worker(item).then(done, done);
        });
      }
      pump();
    });
  };
}

/** One batch through its own limiter: at most `limit` of `items` at a time. */
export function runWithLimit<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  return createLimiter(limit)(items, worker, signal);
}
