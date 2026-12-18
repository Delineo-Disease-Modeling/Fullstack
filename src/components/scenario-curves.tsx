'use client';

import { useMemo, useState } from 'react';
import {
  bandPath,
  buildPanels,
  compactCount,
  curvePath,
  dayTicks,
  METRIC_LABELS,
  type Metric,
  PLOT,
  type Scale,
  showsBand,
  showsRunLines,
  xOf,
  yOf,
  yTicks
} from '@/lib/scenario-curves';
import type { RunGroup } from '@/lib/scenario-runs';
import '@/styles/scenarios.css';

const METRICS: Metric[] = ['new', 'active'];

const SCALES: [Scale, string][] = [
  ['shared', 'Same scale for all'],
  ['own', 'Each its own scale']
];

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

// How the infections grew in each setting: a small chart per setting, all on
// the same axes. n runs of a setting give a band from the lowest to the
// highest run with the median in it; the dashed line is the median of the runs
// without an intervention, for comparison.
export default function ScenarioCurves({
  groups,
  titles,
  zoneChecked
}: {
  groups: RunGroup[];
  titles: ReadonlyMap<string, string>;
  // Whether the runs are known to belong to one zone (all saved runs of a zone)
  // or were named one by one in the web address.
  zoneChecked: boolean;
}) {
  const [metric, setMetric] = useState<Metric>('new');
  const [scale, setScale] = useState<Scale>('shared');
  const { panels, lengthHours } = useMemo(
    () => buildPanels(groups, metric, scale),
    [groups, metric, scale]
  );
  // The legend names only what a chart on the page draws.
  const drawn = panels.filter((panel) => panel.curves !== null);
  const anyRunLines = drawn.some((panel) => showsRunLines(panel.group));
  const anyBand = drawn.some((panel) => showsBand(panel.group));
  const anyReference = panels.some((panel) => panel.reference !== null);
  const anyUnrecorded = drawn.some((panel) => panel.group.steps === null);
  const xMarks = dayTicks(lengthHours);

  return (
    <div className="scenario_curves">
      <fieldset className="hotspot_window_row hotspot_window_fieldset">
        <legend className="sr-only">What the curves count</legend>
        <span className="hotspot_window_label" aria-hidden="true">
          Show
        </span>
        <div className="hotspot_view_toggle">
          {METRICS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={metric === value}
              className={`hotspot_view_toggle_button ${
                metric === value ? 'is-active' : ''
              }`}
              onClick={() => setMetric(value)}
            >
              {METRIC_LABELS[value]}
            </button>
          ))}
        </div>
        <span className="hotspot_window_label" aria-hidden="true">
          Axes
        </span>
        <div className="hotspot_view_toggle">
          {SCALES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={scale === value}
              className={`hotspot_view_toggle_button ${
                scale === value ? 'is-active' : ''
              }`}
              onClick={() => setScale(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="scenario_curves_grid">
        {panels.map(({ group, curves, drawnAt, top, reference }) => {
          const title = titles.get(group.key) ?? '';
          const runs = `${group.n} ${group.n === 1 ? 'run' : 'runs'}`;
          return (
            <figure className="scenario_curve_panel" key={group.key}>
              <figcaption className="scenario_curve_title">
                <span>{title}</span>
                <span className="scenario_muted">{runs}</span>
              </figcaption>
              {curves === null ? (
                <p className="scenario_muted">
                  Not drawn: the runs of this setting were not plotted at the
                  same hours.
                </p>
              ) : (
                <svg
                  className="scenario_curve_svg"
                  viewBox={`0 0 ${PLOT.width} ${PLOT.height}`}
                  role="img"
                  aria-label={`${title}: ${METRIC_LABELS[metric]} over time for ${runs}`}
                >
                  {yTicks(top).map((tick) => (
                    <g key={`y${tick}`}>
                      <line
                        className="scenario_curve_grid"
                        x1={PLOT.left}
                        x2={PLOT.width - PLOT.right}
                        y1={yOf(tick, top)}
                        y2={yOf(tick, top)}
                      />
                      <text
                        className="scenario_curve_label"
                        x={PLOT.left - 4}
                        y={yOf(tick, top) + 3}
                        textAnchor="end"
                      >
                        {compactCount(tick)}
                      </text>
                    </g>
                  ))}
                  {xMarks.map((hour) => (
                    <text
                      key={`x${hour}`}
                      className="scenario_curve_label"
                      x={xOf(hour, lengthHours)}
                      y={PLOT.height - 8}
                      textAnchor="middle"
                    >
                      {hour / 24}
                    </text>
                  ))}
                  {/* Left of the first mark: under the last one it collided. */}
                  <text
                    className="scenario_curve_label"
                    x={PLOT.left - 8}
                    y={PLOT.height - 8}
                    textAnchor="end"
                  >
                    days
                  </text>
                  {showsBand(group) && (
                    <path
                      className="scenario_curve_band"
                      d={bandPath(
                        curves.times,
                        curves.min,
                        curves.max,
                        drawnAt,
                        drawnAt,
                        lengthHours,
                        top
                      )}
                    />
                  )}
                  {showsRunLines(group) &&
                    curves.runs.map((run) => (
                      <path
                        key={run.simId}
                        className={`scenario_curve_run ${
                          showsBand(group) ? 'is-faint' : ''
                        }`}
                        d={curvePath(
                          curves.times,
                          run.values,
                          drawnAt,
                          lengthHours,
                          top
                        )}
                      >
                        <title>
                          {`Run ${run.simId}: ${formatCount(run.values[run.values.length - 1])} ${
                            metric !== 'new'
                              ? 'infected at the end'
                              : run.values[run.values.length - 1] === 1
                                ? 'new infection by the end of the run'
                                : 'new infections by the end of the run'
                          }`}
                        </title>
                      </path>
                    ))}
                  {showsBand(group) && (
                    <path
                      className="scenario_curve_median"
                      d={curvePath(
                        curves.times,
                        curves.median,
                        drawnAt,
                        lengthHours,
                        top
                      )}
                    />
                  )}
                  {reference && (
                    <path
                      className="scenario_curve_reference"
                      d={curvePath(
                        reference.curves.times,
                        reference.curves.median,
                        reference.drawnAt,
                        lengthHours,
                        top
                      )}
                    />
                  )}
                </svg>
              )}
            </figure>
          );
        })}
      </div>

      <ul className="scenario_legend">
        {anyRunLines && (
          <li className="scenario_legend_item">
            <span className="scenario_line_swatch is-run" /> One run
          </li>
        )}
        {anyBand && (
          <>
            <li className="scenario_legend_item">
              <span className="scenario_line_swatch is-band" /> From the lowest
              to the highest run (three or more runs)
            </li>
            <li className="scenario_legend_item">
              <span className="scenario_line_swatch is-median" /> Median of the
              runs
            </li>
          </>
        )}
        {anyReference && (
          <li className="scenario_legend_item">
            <span className="scenario_line_swatch is-reference" /> Median of
            the runs without an intervention
          </li>
        )}
      </ul>
      <p className="scenario_rules">
        {scale === 'shared'
          ? 'Every chart has the same axes, so the curves can be compared.'
          : 'Every chart has its own vertical scale, to show the shape of a setting with few infections.'}{' '}
        A setting with more than 12 runs shows only its band and median.
        {anyUnrecorded &&
          ' Runs whose interventions are not recorded are drawn one by one, without a band.'}
        {!zoneChecked &&
          ' The runs were named in the web address and are not checked for belonging to one zone.'}
      </p>
    </div>
  );
}
