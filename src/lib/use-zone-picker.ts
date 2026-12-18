'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createLimiter, fetchSavedRuns, fetchZoneList } from './scenario-client';
import type { ZoneEntry } from './scenario-zones';

// Saved runs are counted for this many zones at a time.
const COUNT_AT_ONCE = 4;
// A count that has not answered in this long is given up on ("Could not count").
const COUNT_TIMEOUT_MS = 20000;

type Counts = Record<number, number | 'error'>;

type State = {
  phase: 'loading' | 'ready' | 'error';
  message: string | null;
  zones: ZoneEntry[];
  // The saved runs of each zone, as they are counted.
  counts: Counts;
};

const LOADING: State = { phase: 'loading', message: null, zones: [], counts: {} };

function messageOf(error: unknown): string {
  if (error instanceof TypeError) return 'The site did not answer.';
  return error instanceof Error && error.message
    ? error.message
    : 'The zones could not be loaded.';
}

// One zone's saved runs, given up on after COUNT_TIMEOUT_MS so that a request
// that never answers cannot hold one of the few places for ever.
async function countRuns(zoneId: number, signal: AbortSignal): Promise<number> {
  const own = new AbortController();
  const stop = () => own.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, COUNT_TIMEOUT_MS);
  try {
    return (await fetchSavedRuns(zoneId, own.signal)).length;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

// Lists the zones of the site, then counts the saved runs of each zone that is
// ready, a few at a time. Leaving the page cancels what is still going;
// `reload` starts again from the list, `recount` counts again the zones whose
// count failed.
export function useZonePicker() {
  const [state, setState] = useState<State>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Counts the given zones; set by the effect of the current attempt.
  const countZones = useRef<((zones: ZoneEntry[]) => void) | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` restarts the load after "Try again"
  useEffect(() => {
    const mine = new AbortController();
    setState(LOADING);
    const limit = createLimiter(COUNT_AT_ONCE);
    const put = (zoneId: number, value: number | 'error') =>
      setState((prev) =>
        mine.signal.aborted
          ? prev
          : { ...prev, counts: { ...prev.counts, [zoneId]: value } }
      );
    countZones.current = (list) => {
      void limit(
        list,
        async (zone) => {
          try {
            put(zone.id, await countRuns(zone.id, mine.signal));
          } catch {
            put(zone.id, 'error');
          }
        },
        mine.signal
      );
    };
    fetchZoneList(mine.signal)
      .then((zones) => {
        if (mine.signal.aborted) return;
        setState({ phase: 'ready', message: null, zones, counts: {} });
        countZones.current?.(zones.filter((zone) => zone.ready));
      })
      .catch((error: unknown) => {
        if (mine.signal.aborted) return;
        setState({ phase: 'error', message: messageOf(error), zones: [], counts: {} });
      });
    return () => {
      mine.abort();
      countZones.current = null;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const recount = useCallback(() => {
    const { zones, counts } = stateRef.current;
    const failed = zones.filter((zone) => counts[zone.id] === 'error');
    if (failed.length === 0) return;
    setState((prev) => {
      const next = { ...prev.counts };
      for (const zone of failed) delete next[zone.id];
      return { ...prev, counts: next };
    });
    countZones.current?.(failed);
  }, []);

  return { ...state, reload, recount };
}
