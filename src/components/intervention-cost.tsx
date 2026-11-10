'use client';

import { useEffect, useId, useState } from 'react';
import { fetchChartData } from '@/lib/chartdata-client';
import {
  buildInterventionCost,
  COST_SCOPE_NOTE,
  type InterventionCost as Cost,
  type CostResult,
  describeAverted,
  describeHoursPerResident,
  formatCount,
  looksUnfinished,
  PERSON_HOUR_EXPLANATION
} from '@/lib/intervention-cost';

// A run that has only just finished can answer with its metadata alone for a
// moment (its statistics are stored a little after its map is ready). Ask again
// every few seconds, for about two minutes, before giving up.
const RETRY_MS = 3000;
const MAX_ATTEMPTS = 40;
// The whole look, including the waiting that fetchChartData does itself while a
// run answers "still processing" (it asks again every 15 seconds for as long as
// it is allowed to), ends after this long: a run whose statistics are never
// stored must not be asked about for ever. Nothing is shown then.
const DEADLINE_MS = 5 * 60 * 1000;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

const MUTED_TONE = 'text-(--color-text-muted)';
// Same colors as the comparison cards above: green = fewer infections.
const GOOD_TONE = 'text-green-600';
const BAD_TONE = 'text-amber-600';

// What came back for one pair of runs. It carries the pair it belongs to, so
// the numbers of the previous pair are never shown under a new one.
type Loaded =
  | { key: string; status: 'ready'; result: CostResult }
  | { key: string; status: 'error' };

function Item({
  label,
  value,
  valueClassName,
  detail
}: {
  label: string;
  value: string;
  valueClassName?: string;
  detail: string | null;
}) {
  return (
    <div className="intervention_cost_item">
      <dt>{label}</dt>
      <dd>
        <span className={`intervention_cost_value ${valueClassName ?? ''}`}>
          {value}
        </span>
        {detail && <span className="intervention_cost_detail">{detail}</span>}
      </dd>
    </div>
  );
}

function Numbers({ cost }: { cost: Cost }) {
  const tone =
    cost.averted > 0 ? GOOD_TONE : cost.averted < 0 ? BAD_TONE : MUTED_TONE;
  return (
    <dl className="intervention_cost_grid">
      <Item
        label="Kept home by lockdown"
        value={`${formatCount(cost.lockdownHours)} person-hours`}
        detail={describeHoursPerResident(cost.lockdownHours, cost.residents)}
      />
      <Item
        label="Kept home by self-isolation"
        value={`${formatCount(cost.selfIsolationHours)} person-hours`}
        detail={describeHoursPerResident(
          cost.selfIsolationHours,
          cost.residents
        )}
      />
      <Item
        label="New infections, compared with the baseline"
        value={describeAverted(cost.averted)}
        valueClassName={tone}
        detail={`${formatCount(cost.interventionNew)} with the interventions, ${formatCount(cost.baselineNew)} in the baseline`}
      />
    </dl>
  );
}

/**
 * "What the interventions cost": under the scenario comparison, how many hours
 * lockdown and self-isolation kept people away from places, next to how many
 * infections that bought. Shown only for an intervention run with a baseline,
 * and only when the run recorded the counts.
 */
export default function InterventionCost({
  interventionSimId,
  baselineSimId
}: {
  interventionSimId: number;
  baselineSimId: number;
}) {
  const headingId = useId();
  const key = `${interventionSimId}:${baselineSimId}`;
  const valid =
    Number.isInteger(interventionSimId) &&
    interventionSimId > 0 &&
    Number.isInteger(baselineSimId) &&
    baselineSimId > 0 &&
    interventionSimId !== baselineSimId;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!valid) {
      // Also forget an earlier pair here: coming back to it must not show its
      // old result or error while the new request is running.
      setLoaded(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const deadline = setTimeout(() => controller.abort(), DEADLINE_MS);
    // A result or an error from an earlier visit to this same pair must not
    // show while the new request is running.
    setLoaded(null);
    (async () => {
      try {
        for (let attempt = 1; ; attempt += 1) {
          const [intervention, baseline] = await Promise.all([
            fetchChartData(interventionSimId, null, signal),
            fetchChartData(baselineSimId, null, signal)
          ]);
          if (signal.aborted) {
            return;
          }
          if (
            (looksUnfinished(intervention) || looksUnfinished(baseline)) &&
            attempt < MAX_ATTEMPTS
          ) {
            await wait(RETRY_MS, signal);
            if (signal.aborted) {
              return;
            }
            continue;
          }
          setLoaded({
            key,
            status: 'ready',
            result: buildInterventionCost({ intervention, baseline })
          });
          return;
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          return;
        }
        console.error('Cost of the interventions failed:', err);
        if (!signal.aborted) {
          setLoaded({ key, status: 'error' });
        }
        // The other run's request may still be waiting (it polls while the run
        // is processing); nothing can use its answer any more.
        controller.abort();
      }
    })();
    return () => {
      clearTimeout(deadline);
      controller.abort();
    };
  }, [valid, interventionSimId, baselineSimId, key]);

  if (!valid || !loaded || loaded.key !== key) {
    return null;
  }
  if (loaded.status === 'error') {
    return (
      <p className={`intervention_cost_note ${MUTED_TONE}`}>
        The cost of the interventions could not be loaded.
      </p>
    );
  }
  const { result } = loaded;
  if (!result.ok) {
    return null;
  }

  return (
    <section className="intervention_cost" aria-labelledby={headingId}>
      <h3 id={headingId} className="intervention_cost_title">
        What the interventions cost
      </h3>
      <Numbers cost={result.cost} />
      <p className="intervention_cost_note">{PERSON_HOUR_EXPLANATION}</p>
      <p className="intervention_cost_note">{COST_SCOPE_NOTE}</p>
    </section>
  );
}
