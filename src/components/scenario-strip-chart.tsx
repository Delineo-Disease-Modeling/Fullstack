'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FEW_INFECTIONS_PERCENT } from '@/lib/no-spread';
import {
  assignLanes,
  axisMaxFor,
  axisPosition,
  axisTicks,
  formatMedian,
  minLaneGap,
  type RunGroup,
  type RunSummary
} from '@/lib/scenario-runs';
import '@/styles/scenarios.css';

const LANE_PX = 20;
// The track's width before it has been measured.
const FIRST_TRACK_PX = 560;

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/** The text of a run's tooltip and of the label read for it. */
export function describeRun(run: RunSummary): string {
  const peak =
    run.peakInfected > 0
      ? `Most infected at once: ${formatCount(run.peakInfected)}, on day ${(run.peakHour / 24).toFixed(1)}${run.peakNotReached ? ' (within the last 24 hours)' : ''}`
      : 'Nobody infected at once besides the start';
  return [
    `Run ${run.simId}`,
    `${formatCount(run.newInfections)} new ${run.newInfections === 1 ? 'infection' : 'infections'}`,
    peak
  ].join('\n');
}

function rowStats(group: RunGroup): string {
  const runs = `${group.n} ${group.n === 1 ? 'run' : 'runs'}`;
  if (group.n === 1) return runs;
  const range =
    group.min === group.max
      ? formatCount(group.min)
      : `${formatCount(group.min)} to ${formatCount(group.max)}`;
  return group.median === null
    ? `${runs} · ${range}`
    : `${runs} · ${range} · median ${formatMedian(group.median)}`;
}

// One dot per run on a log axis, one row per set of settings. The page reads
// the same numbers in the table below, so nothing here is only in the picture.
export default function ScenarioStripChart({
  groups,
  titles,
  zoneChecked
}: {
  groups: RunGroup[];
  // The title of every row, by group key.
  titles: ReadonlyMap<string, string>;
  // Whether the runs are known to belong to one zone (all saved runs of a zone)
  // or were named one by one in the web address.
  zoneChecked: boolean;
}) {
  const largest = Math.max(0, ...groups.map((group) => group.max));
  const axisMax = axisMaxFor(largest);
  const ticks = axisTicks(axisMax);
  const anyHollow = groups.some((group) =>
    group.runs.some((run) => run.outcome !== 'spread')
  );
  const anySingle = groups.some((group) => group.n === 1);

  // Dots on one lane must be a dot apart whatever the width of the track.
  const [trackWidth, setTrackWidth] = useState(FIRST_TRACK_PX);
  const observer = useRef<ResizeObserver | null>(null);
  const measure = useCallback((node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node) return;
    const update = () => setTrackWidth(node.getBoundingClientRect().width);
    update();
    observer.current = new ResizeObserver(update);
    observer.current.observe(node);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  const gap = minLaneGap(trackWidth);

  return (
    <div className="scenario_chart">
      <div className="scenario_chart_rows">
        {groups.map((group, rowIndex) => {
          const positions = group.runs.map((run) =>
            axisPosition(run.newInfections, axisMax)
          );
          const { lanes, count } = assignLanes(positions, gap);
          return (
            <div className="scenario_row" key={group.key}>
              <div className="scenario_row_label">
                {titles.get(group.key) ?? ''}
              </div>
              <div
                ref={rowIndex === 0 ? measure : undefined}
                className="scenario_row_track"
                style={{ height: Math.max(1, count) * LANE_PX + 12 }}
              >
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className="scenario_gridline"
                    style={{ left: `${axisPosition(tick, axisMax) * 100}%` }}
                  />
                ))}
                {group.runs.map((run, index) => (
                  <Link
                    key={run.simId}
                    href={`/simulator/${run.simId}`}
                    // Each dot would otherwise prefetch its run page.
                    prefetch={false}
                    className={`scenario_dot ${
                      run.outcome === 'spread' ? '' : 'is-hollow'
                    } ${positions[index] > 0.55 ? 'is-flipped' : ''}`}
                    style={{
                      left: `${positions[index] * 100}%`,
                      top: 6 + lanes[index] * LANE_PX
                    }}
                    data-tip={describeRun(run)}
                    aria-label={`${describeRun(run).replaceAll('\n', ', ')}. Open this run.`}
                  />
                ))}
              </div>
              <div className="scenario_row_stats">{rowStats(group)}</div>
            </div>
          );
        })}
      </div>

      <div className="scenario_axis">
        <div className="scenario_axis_spacer" />
        <div className="scenario_axis_track">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="scenario_tick"
              style={{ left: `${axisPosition(tick, axisMax) * 100}%` }}
            >
              {formatCount(tick)}
            </span>
          ))}
        </div>
        <div className="scenario_axis_spacer" />
      </div>
      <p className="scenario_axis_title">
        New infections in the whole run (log scale, so that 0 and thousands fit
        on one line)
      </p>

      <ul className="scenario_legend">
        <li className="scenario_legend_item">
          <span className="scenario_swatch" /> One run
        </li>
        {anyHollow && (
          <li className="scenario_legend_item">
            <span className="scenario_swatch is-hollow" /> Fewer than{' '}
            {FEW_INFECTIONS_PERCENT}% of the people simulated were newly
            infected
          </li>
        )}
      </ul>
      <p className="scenario_rules">
        A row is a set of runs with the same interventions, closed places,
        disease, DMP mode, random seed setting, number of people simulated and
        infected at the start, and length. The disease matrix is not recorded in
        a run, so it is not compared. Click a dot to open the run.
        {anySingle &&
          ' A row with one run shows one random draw; the same settings can end very differently.'}
        {!zoneChecked &&
          ' The runs were named in the web address and are not checked for belonging to one zone.'}
      </p>
    </div>
  );
}
