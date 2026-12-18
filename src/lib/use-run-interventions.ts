'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChartData } from './chartdata-client';
import {
  createRunWatcher,
  isStillProcessing,
  readRunInterventions
} from './intervention-markers';

type RunIds = {
  simId: number | null | undefined;
  baselineSimId: number | null | undefined;
  disabledPoiSimId: number | null | undefined;
};

// What is kept of one run: its recorded interventions and its last hour.
type RunInterventions = { interventions: unknown; until: number };

// A run that is still being processed, or an ask that failed, is asked for
// again after this long: at most this many answers of a run being processed,
// this many failures in a row, and ten minutes for a run in all.
const RETRY_MS = 5000;
const MAX_TRIES = 120;
const MAX_FAILURES = 3;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// The interventions of the runs a chart shows, by run id, for the lines drawn
// on the outcome charts, and the last hour of each run: a chart that overlays a
// longer run must not draw a change after this one had ended.
//
// Only the zone-wide chart data carries them (`metadata.interventions`); the
// answer for a single place has no metadata, and the chart clears its data
// whenever the selection changes. So each run's interventions are kept here as
// soon as a zone-wide answer arrives (`rememberInterventions`). A run's
// settings never change, so an entry never needs refreshing.
//
// Two kinds of answer leave a run without an entry, and both are asked for
// here, zone-wide, for its interventions only (one asker per run, see
// `createRunWatcher`):
// - A run that is still being processed answers with its metadata only, which
//   does not say where the run ends. Nothing is kept or drawn for it then; it
//   is asked for again every few seconds until the answer says where it ended
//   (for ten minutes at most). `rememberInterventions` starts this, whether or
//   not a place is selected.
// - When a place is selected before a run's zone-wide answer has arrived, that
//   request is cancelled with the rest of the chart's requests and nothing
//   would ever fill the entry. So whenever a place is selected, the runs that
//   are still missing are asked for (which also retries a request that failed
//   for an earlier selection).
// `placeKey` names the selected place, or is null when none is selected.
export function useRunInterventions(
  { simId, baselineSimId, disabledPoiSimId }: RunIds,
  placeKey: string | null
) {
  const [interventionsBySim, setInterventionsBySim] = useState<
    Record<number, RunInterventions>
  >({});

  // Keeps the interventions of a run whose answer says where it ended; false
  // for any other answer.
  const keepRun = useCallback((id: number, data: unknown): boolean => {
    const run = readRunInterventions(data);
    if (run === null) return false;
    const { interventions, until } = run;
    setInterventionsBySim((prev) =>
      prev[id]?.interventions === interventions && prev[id]?.until === until
        ? prev
        : { ...prev, [id]: { interventions, until } }
    );
    return true;
  }, []);

  const [watcher] = useState(() =>
    createRunWatcher({
      fetchAnswer: (id, signal) => fetchChartData(id, null, signal),
      wait: (signal) => wait(RETRY_MS, signal),
      maxTries: MAX_TRIES,
      maxFailures: MAX_FAILURES,
      maxMs: RETRY_MS * MAX_TRIES,
      onEnd: (id, answer) => {
        keepRun(id, answer);
      },
      onError: (id, err) => {
        console.error(`Intervention lines for run ${id} failed:`, err);
      }
    })
  );

  // Called with the zone-wide answers the chart itself fetched. An answer that
  // is kept ends any asking for that run; the answer of a run being processed
  // is the first ask of the watcher's.
  const rememberInterventions = useCallback(
    (id: number, data: unknown) => {
      if (keepRun(id, data)) {
        watcher.cancel(id);
      } else if (isStillProcessing(data)) {
        watcher.watch(id, data);
      }
    },
    [keepRun, watcher]
  );

  // The latest entries, read by the effect below without making it restart
  // every time one arrives.
  const knownRef = useRef(interventionsBySim);
  useEffect(() => {
    knownRef.current = interventionsBySim;
  }, [interventionsBySim]);

  useEffect(() => () => watcher.stop(), [watcher]);

  useEffect(() => {
    const ids = [...new Set([simId, baselineSimId, disabledPoiSimId])].filter(
      (id): id is number => id != null
    );
    watcher.keepOnly(ids);
    if (placeKey == null) return;
    for (const id of ids) {
      if (!(id in knownRef.current)) watcher.watch(id);
    }
  }, [placeKey, simId, baselineSimId, disabledPoiSimId, watcher]);

  return { interventionsBySim, rememberInterventions };
}
