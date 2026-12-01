'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import Button from '@/components/ui/button';
import {
  countOf,
  describeCreated,
  describeRunCount,
  describeZone,
  emptyZoneCount,
  FILTER_FROM,
  filterZones,
  visibleZones,
  zoneHref
} from '@/lib/scenario-zones';
import { useZonePicker } from '@/lib/use-zone-picker';
import '@/styles/scenarios.css';

// What "Compare saved runs" shows when the web address names no zone and no
// runs: the zones of the site that have saved runs, each a link to its page.
export default function ScenarioZonePicker() {
  const { phase, message, zones, counts, reload, recount } = useZonePicker();
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);

  // What is said about each zone, worked out once for the list (not at every
  // count that arrives).
  const meta = useMemo(
    () =>
      new Map(
        zones.map((zone) => [
          zone.id,
          [`#${zone.id}`, describeZone(zone), describeCreated(zone.createdAt)]
            .filter((part) => part !== '')
            .join(' · ')
        ])
      ),
    [zones]
  );
  const matching = filterZones(zones, query);
  // The button speaks of the zones the filter lets through.
  const empty = emptyZoneCount(matching, counts);
  const counting = zones.filter(
    (zone) => zone.ready && counts[zone.id] === undefined
  ).length;
  const failed = zones.filter((zone) => counts[zone.id] === 'error').length;
  const listed = visibleZones(matching, counts, showEmpty);

  return (
    <section className="sim_run_panel scenario_panel">
      <div>
        <span className="sim_run_section_kicker">Saved runs</span>
        <h1 className="sim_run_section_title">Compare saved runs</h1>
      </div>
      <p className="scenario_lead">
        Pick a zone to see all its saved runs side by side, grouped by the
        settings they were run with.
      </p>

      {phase === 'loading' && (
        <output className="scenario_progress">Loading the zones...</output>
      )}

      {phase === 'error' && (
        <div className="scenario_zone_error">
          <p className="scenario_lead">{message}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {phase === 'ready' && (
        <>
          {zones.length > FILTER_FROM && (
            <input
              type="search"
              className="scenario_zone_filter"
              aria-label="Filter the zones by name or number"
              placeholder="Filter by name or number"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          )}

          {listed.length > 0 && (
            <ul className="scenario_zone_list">
              {listed.map((zone) => (
                <li key={zone.id}>
                  <Link
                    href={zoneHref(zone.id)}
                    prefetch={false}
                    className="scenario_zone_row"
                  >
                    <span className="scenario_zone_name">{zone.name}</span>
                    <span className="scenario_zone_runs">
                      {describeRunCount(countOf(zone, counts))}
                    </span>
                    <span className="scenario_zone_meta">{meta.get(zone.id)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {listed.length === 0 && (
            <p className="scenario_muted">
              {zones.length === 0
                ? 'The site lists no zones.'
                : query.trim() !== ''
                  ? 'No zone matches.'
                  : counting > 0
                    ? 'Counting the saved runs...'
                    : 'No zone has saved runs yet.'}
            </p>
          )}

          {counting > 0 && listed.length > 0 && (
            <p className="scenario_muted">
              Counting the saved runs of {counting}{' '}
              {counting === 1 ? 'zone' : 'zones'}...
            </p>
          )}

          {failed > 0 && counting === 0 && (
            <div>
              <Button variant="secondary" onClick={recount}>
                Count the {failed} {failed === 1 ? 'zone' : 'zones'} that failed
                again
              </Button>
            </div>
          )}

          {(showEmpty || empty > 0) && (
            <div>
              <Button
                variant="secondary"
                onClick={() => setShowEmpty((value) => !value)}
              >
                {showEmpty
                  ? 'Hide the zones without saved runs'
                  : `Show ${empty} ${empty === 1 ? 'zone' : 'zones'} without saved runs`}
              </Button>
            </div>
          )}
        </>
      )}

      <p className="scenario_muted">
        Runs that are not saved are not listed. To compare particular runs, name
        them in the web address:{' '}
        <code>/simulator/scenarios?runs=187,190,194</code>
      </p>
    </section>
  );
}
