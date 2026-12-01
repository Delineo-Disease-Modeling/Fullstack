'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createLimiter,
  fetchRunChart,
  fetchSavedRuns,
  fetchZoneInfo,
  type ZoneInfo
} from './scenario-client';
import {
  type RunSummary,
  type SavedRun,
  type ScenarioTarget,
  summarizeRun,
  targetKey
} from './scenario-runs';

// Chart data of this many runs is read at a time (about 180 KB each).
const READ_AT_ONCE = 4;

export type EntryState =
  | { status: 'loading' }
  | { status: 'ready'; summary: RunSummary }
  // The run's statistics are not stored yet.
  | { status: 'processing' }
  // The chart data is incomplete or does not say how many were infected at the start.
  | { status: 'unreadable' }
  | { status: 'error'; message: string };

type State = {
  // The target this state belongs to; an answer for another target is dropped.
  key: string;
  phase: 'idle' | 'listing' | 'ready' | 'error';
  message: string | null;
  zone: ZoneInfo | null;
  // Every run the target names: all saved runs of the zone, or the runs named.
  saved: SavedRun[];
  entries: Record<number, EntryState>;
};

const NO_RUNS: SavedRun[] = [];
const NO_ENTRIES: Record<number, EntryState> = {};

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof TypeError) return 'The site did not answer.';
  return error instanceof Error && error.message ? error.message : fallback;
}

// Lists the runs of the target, then reads the chart data of the first `limit`
// of them, a few at a time, and keeps one entry per run. A change of target (or
// leaving the page) cancels what is still going. More `limit` reads only the
// runs that were not read yet.
export function useScenarioRuns(target: ScenarioTarget, limit: number) {
  const key = targetKey(target);
  const targetRef = useRef(target);
  targetRef.current = target;
  const [state, setState] = useState<State>({
    key,
    phase: 'idle',
    message: null,
    zone: null,
    saved: [],
    entries: {}
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);
  // One limiter for the whole target, so that "Show more" while earlier reads
  // are still going does not add a second set of parallel requests.
  const limiter = useRef<ReturnType<typeof createLimiter> | null>(null);
  // The runs whose data has been asked for under the current target.
  const requested = useRef<Set<number>>(new Set());

  useEffect(() => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    limiter.current = createLimiter(READ_AT_ONCE);
    requested.current = new Set();
    const current = targetRef.current;
    const base = {
      key,
      message: null,
      zone: null,
      saved: [] as SavedRun[],
      entries: {}
    };
    const alive = (prev: State) => prev.key === key && !mine.signal.aborted;

    if (current.kind === 'none') {
      setState({ ...base, phase: 'idle' });
    } else if (current.kind === 'invalid') {
      setState({ ...base, phase: 'error', message: current.message });
    } else if (current.kind === 'runs') {
      setState({
        ...base,
        phase: 'ready',
        saved: current.simIds.map((simId) => ({
          simId,
          name: `Run ${simId}`,
          createdAt: null
        }))
      });
    } else {
      setState({ ...base, phase: 'listing' });
      // The zone's name is only a title: the list does not wait for it.
      fetchZoneInfo(current.zoneId, mine.signal)
        .then((zone) => {
          setState((prev) => (alive(prev) ? { ...prev, zone } : prev));
        })
        .catch(() => {});
      fetchSavedRuns(current.zoneId, mine.signal)
        .then((saved) => {
          setState((prev) =>
            alive(prev) ? { ...prev, phase: 'ready', saved } : prev
          );
        })
        .catch((error: unknown) => {
          setState((prev) =>
            alive(prev)
              ? {
                  ...prev,
                  phase: 'error',
                  message: messageOf(error, 'The runs could not be loaded.')
                }
              : prev
          );
        });
    }
    return () => mine.abort();
  }, [key]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the reads after "Try again"; the rest of the state only changes `entries`
  useEffect(() => {
    const mine = controller.current;
    const run = limiter.current;
    if (state.phase !== 'ready' || state.key !== key || !mine || !run) return;
    const pending = state.saved
      .slice(0, limit)
      .filter((run) => !requested.current.has(run.simId));
    if (pending.length === 0) return;
    for (const run of pending) requested.current.add(run.simId);
    const put = (simId: number, entry: EntryState) =>
      setState((prev) =>
        prev.key === key && !mine.signal.aborted
          ? { ...prev, entries: { ...prev.entries, [simId]: entry } }
          : prev
      );
    for (const run of pending) put(run.simId, { status: 'loading' });
    void run(
      pending,
      async (saved) => {
        try {
          const result = await fetchRunChart(saved.simId, mine.signal);
          if (mine.signal.aborted) return;
          if (result.kind === 'processing') {
            put(saved.simId, { status: 'processing' });
            return;
          }
          const read = summarizeRun(saved, result.chart);
          put(
            saved.simId,
            read.ok
              ? { status: 'ready', summary: read.summary }
              : { status: read.reason }
          );
        } catch (error) {
          if (mine.signal.aborted) return;
          put(saved.simId, {
            status: 'error',
            message: messageOf(error, 'The run could not be loaded.')
          });
        }
      },
      mine.signal
    );
  }, [state.phase, state.key, state.saved, key, limit, attempt]);

  // Asks again for the runs that failed or were still processing.
  const retry = useCallback(() => {
    const failed = Object.entries(stateRef.current.entries)
      .filter(([, entry]) => entry.status === 'error' || entry.status === 'processing')
      .map(([simId]) => Number(simId));
    if (failed.length === 0) return;
    for (const simId of failed) requested.current.delete(simId);
    setState((prev) => {
      const entries = { ...prev.entries };
      for (const simId of failed) delete entries[simId];
      return { ...prev, entries };
    });
    setAttempt((count) => count + 1);
  }, []);

  // For the render between a change of target and its effect, show nothing
  // rather than the previous target's runs.
  const own = state.key === key ? state : null;
  const saved = own?.saved ?? NO_RUNS;
  const shown = useMemo(() => saved.slice(0, limit), [saved, limit]);
  return {
    phase: own?.phase ?? 'idle',
    message: own?.message ?? null,
    zone: own?.zone ?? null,
    saved,
    shown,
    entries: own?.entries ?? NO_ENTRIES,
    retry
  };
}

