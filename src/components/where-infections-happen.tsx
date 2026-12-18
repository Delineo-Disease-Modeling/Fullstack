'use client';

import { useId, useMemo, useState } from 'react';
import {
  chooseSeries,
  describeMix,
  categoryCoverage,
  formatPerPlace,
  formatShare,
  rankRows,
  stackSeries,
  summarizeSettings
} from '@/lib/category-incidence';
import {
  type DailyIncidence,
  MAX_DAY_COLUMNS,
  toHeatPlaces
} from '@/lib/daily-incidence';
import type { DailyFailure } from '@/lib/daily-incidence-client';
import { PLACE_GROUPS } from '@/lib/place-groups';
import { type DailyState, useDailyIncidence } from '@/lib/use-daily-incidence';
import type { PapData, RunIncidence } from '@/stores/mapdata';
import SettingsStackChart, {
  type ChartMode,
  seriesColor
} from './settings-stack-chart';
import '@/styles/where-infections.css';

const MESSAGES: Record<DailyFailure, string> = {
  'no-grid': 'A by-day view is not available for this run.',
  'no-days': 'A by-day view is not available for this run.',
  'starts-late': 'A by-day view is not available for this run.',
  'bad-places': 'A by-day view is not available for this run.',
  'bad-frames': 'A by-day view is not available for this run.',
  'too-long': `Runs longer than ${MAX_DAY_COLUMNS} days are not shown by day.`,
  decreasing:
    'The recorded counts of this run go down from one day to the next, so no by-day view is shown.',
  mismatch:
    'The days of this run do not add up to its whole-run counts, so no by-day view is shown.',
  inexact: 'The counts of this run are too large to add up exactly.'
};

function statusText(state: DailyState): string {
  switch (state.status) {
    case 'loading':
      return 'Loading the days…';
    case 'error':
      return state.message;
    case 'unavailable':
      return MESSAGES[state.reason];
    case 'ready':
      return 'The days are loaded.';
    default:
      return '';
  }
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}

function Loaded({
  daily,
  places
}: {
  daily: DailyIncidence;
  places: NonNullable<PapData['places']>;
}) {
  const [mode, setMode] = useState<ChartMode>('counts');
  const catalog = useMemo(() => toHeatPlaces(places), [places]);
  const summary = useMemo(
    () => summarizeSettings(daily, catalog),
    [daily, catalog]
  );
  const plan = useMemo(() => chooseSeries([summary]), [summary]);
  const series = useMemo(() => stackSeries(summary, plan), [summary, plan]);
  const mix = useMemo(() => describeMix(summary), [summary]);
  const rows = useMemo(() => rankRows(summary), [summary]);

  if (summary.total === 0) {
    return (
      <div className="hotspot_empty">
        {summary.hasHome
          ? 'No new infections were recorded in this run.'
          : 'No new infections were recorded in places, and this run does not record infections at home.'}
      </div>
    );
  }

  const restIndex = plan.keys.indexOf('rest');
  const folded = new Set<string>(plan.folded);
  const colorOf = (key: string): string | null => {
    const index = plan.keys.indexOf(key as (typeof plan.keys)[number]);
    if (index >= 0) return seriesColor(index);
    if (folded.has(key) && restIndex >= 0) return seriesColor(restIndex);
    return null;
  };

  const coverage = categoryCoverage(catalog);
  // The home-against-places split is the old summary above the ranking; this
  // line only adds the biggest group of places.
  const infections = mix.total === 1 ? 'new infection' : 'new infections';
  const headline = [
    // The time window above does not narrow this section, so it says so.
    summary.hasHome
      ? `${count(mix.total)} ${infections} over the whole run.`
      : `${count(mix.total)} ${infections} in places over the whole run.`,
    mix.topGroup
      ? `Among places, ${mix.topGroup.label} had the most: ${count(mix.topGroup.total)} (${mix.topGroup.share} of all).`
      : 'No place had a new infection.'
  ].join(' ');

  return (
    <>
      <p className="settings_headline">{headline}</p>
      <fieldset className="hotspot_window_row hotspot_window_fieldset">
        <legend className="sr-only">Chart values</legend>
        <span className="hotspot_window_label" aria-hidden="true">
          Show
        </span>
        <div className="hotspot_view_toggle">
          {(
            [
              ['counts', 'Infections'],
              ['share', 'Share of each day']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              className={`hotspot_view_toggle_button ${
                mode === value ? 'is-active' : ''
              }`}
              onClick={() => setMode(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <SettingsStackChart
        columns={daily.columns}
        series={series}
        mode={mode}
        summary={`New infections by day, stacked by setting${mode === 'share' ? ' as shares of each day' : ''}. ${headline}`}
      />
      <section
        className="hotspot_heatmap_scroll"
        aria-label="New infections by setting, scrollable"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls sideways must be reachable from the keyboard
        tabIndex={0}
      >
        <table className="settings_table">
          <caption className="sr-only">
            New infections by setting over the whole run
          </caption>
          <thead>
            <tr>
              <th scope="col">Setting</th>
              <th scope="col">Infections</th>
              <th scope="col">Share</th>
              <th scope="col">Places</th>
              <th scope="col">Per place</th>
              <th scope="col">Most infections in one place</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const color = colorOf(row.key);
              return (
                <tr key={row.key}>
                  <th scope="row">
                    <span
                      className="settings_swatch"
                      style={
                        color
                          ? { backgroundColor: color }
                          : { border: '1px solid #c3c2b7' }
                      }
                      aria-hidden="true"
                    />
                    {row.label}
                    {folded.has(row.key) && (
                      <span className="settings_in_rest">
                        {' '}
                        (in “All other settings”)
                      </span>
                    )}
                  </th>
                  <td>{count(row.total)}</td>
                  <td>{formatShare(row.total, summary.total)}</td>
                  <td>{row.key === 'home' ? '' : count(row.places)}</td>
                  <td>{formatPerPlace(row.perPlace)}</td>
                  <td className="settings_table_text">
                    {row.biggest
                      ? `${row.biggest.label}: ${count(row.biggest.total)} of ${count(row.total)}`
                      : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {!summary.hasHome && (
        <p className="hotspot_heatmap_note">
          This run does not record infections at home, so only places are shown.
        </p>
      )}
      {coverage !== 'grouped' && catalog.length > 0 && (
        <p className="hotspot_heatmap_note">
          {coverage === 'unrecognized'
            ? 'None of this run’s place categories is in the grouping table, so all places are shown as one setting.'
            : 'None of this run’s places has a usable category title, so all places are shown as one setting.'}
        </p>
      )}
      <p className="hotspot_heatmap_note">
        A setting with many places has more chances to add up: compare “Per
        place” as well as the total. When a setting has few places, one place
        can account for most of it (last column).
      </p>
      <details className="settings_groups">
        <summary>How places are grouped</summary>
        <p className="hotspot_heatmap_note">
          A place with an industry title is folded into one of these settings
          by the wording of the title; the first matching rule wins, and a title
          no rule matches goes to “Other settings”.
        </p>
        <ul>
          {PLACE_GROUPS.map((group) => (
            <li key={group.id}>
              <strong>{group.label}</strong>: {group.examples}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

// "Where infections happen": the by-day new infections of one run, folded into
// broad settings (home, schools, food and drink, ...) and stacked over the
// days. Loaded only when the section is opened, from the same by-day frames as
// the heatmap; it follows the run the hotspot panel shows.
export default function WhereInfectionsHappen({
  simId,
  timesteps,
  places,
  wholeRun
}: {
  simId: number | null;
  timesteps: readonly number[] | null;
  places: PapData['places'] | null;
  wholeRun: RunIncidence | null;
}) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const bodyId = useId();
  const { state, retry } = useDailyIncidence({
    enabled: open,
    simId,
    timesteps,
    places,
    wholeRun
  });

  return (
    <section className="hotspot_heatmap" aria-labelledby={headingId}>
      <div className="hotspot_heatmap_header">
        <h3 id={headingId} className="poi_rankings_subtitle">
          Where infections happen
        </h3>
        <button
          type="button"
          className="hotspot_heatmap_toggle"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Hide' : 'Show by setting'}
        </button>
      </div>
      <output className="sr-only">{open ? statusText(state) : ''}</output>
      {open && (
        <div
          id={bodyId}
          className="hotspot_heatmap_body"
          aria-busy={state.status === 'loading'}
        >
          {state.status === 'loading' && (
            <div className="hotspot_empty" aria-hidden="true">
              {/* A share, not a count of days: the frame at hour 0 is
                  downloaded too. */}
              {state.total > 0
                ? `Loading the days… ${Math.floor((state.done * 100) / state.total)}%`
                : 'Loading the days…'}
            </div>
          )}
          {state.status === 'error' && (
            <div className="hotspot_empty">
              <span className="hotspot_window_error">
                {state.message}{' '}
                <button
                  type="button"
                  className="hotspot_window_retry"
                  onClick={retry}
                >
                  Retry
                </button>
              </span>
            </div>
          )}
          {state.status === 'unavailable' && (
            <div className="hotspot_empty">{MESSAGES[state.reason]}</div>
          )}
          {state.status === 'ready' && places && (
            <Loaded daily={state.daily} places={places} />
          )}
        </div>
      )}
    </section>
  );
}
