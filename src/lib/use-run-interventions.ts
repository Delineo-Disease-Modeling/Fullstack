'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchChartData } from './chartdata-client';
import type { ChartData } from './simulation-data';

type RunIds = {
  simId: number | null | undefined;
  baselineSimId: number | null | undefined;
  disabledPoiSimId: number | null | undefined;
};

// The interventions of the runs a chart shows, by run id, for the lines drawn
// on the outcome charts.
//
// Only the zone-wide chart data carries them (`metadata.interventions`); the
// answer for a single place has no metadata, and the chart clears its data
// whenever the selection changes. So each run's interventions are kept here as
// soon as a zone-wide answer arrives (`rememberInterventions`). A run's
// settings never change, so an entry never needs refreshing.
//
// When a place is selected before a run's zone-wide answer has arrived, that
// request is cancelled with the rest of the chart's requests and nothing would
// ever fill the entry. So whenever the selection changes to a place, the runs
// that are still missing are fetched here, zone-wide, for their interventions
// only (which also retries a fetch that failed for an earlier selection).
// `placeKey` names the selected place, or is null when none is selected.
export function useRunInterventions(
  { simId, baselineSimId, disabledPoiSimId }: RunIds,
  placeKey: string | null
) {
  const [interventionsBySim, setInterventionsBySim] = useState<
    Record<number, unknown>
  >({});

  const rememberInterventions = useCallback(
    (id: number, data: ChartData | null) => {
      const metadata = data?.metadata;
      if (
        metadata == null ||
        typeof metadata !== 'object' ||
        !('interventions' in metadata)
      ) {
        return;
      }
      const { interventions } = metadata;
      setInterventionsBySim((prev) =>
        prev[id] === interventions ? prev : { ...prev, [id]: interventions }
      );
    },
    []
  );

  // The latest entries, read by the effect below without making it restart
  // every time one arrives.
  const knownRef = useRef(interventionsBySim);
  useEffect(() => {
    knownRef.current = interventionsBySim;
  }, [interventionsBySim]);

  useEffect(() => {
    if (placeKey == null) return;
    const controller = new AbortController();
    const { signal } = controller;
    for (const id of new Set([simId, baselineSimId, disabledPoiSimId])) {
      if (id == null || id in knownRef.current) continue;
      fetchChartData(id, null, signal)
        .then((data) => {
          if (!signal.aborted) rememberInterventions(id, data);
        })
        .catch((err) => {
          if ((err as Error).name !== 'AbortError') {
            console.error(`Intervention lines for run ${id} failed:`, err);
          }
        });
    }
    return () => controller.abort();
  }, [placeKey, simId, baselineSimId, disabledPoiSimId, rememberInterventions]);

  return { interventionsBySim, rememberInterventions };
}
