'use client';

import { useId, useMemo, useState } from 'react';
import {
  changeSeries,
  chooseSeries,
  compareSettings,
  countAxisTop,
  formatChange,
  formatPercentChange,
  rankRows,
  type SettingChange,
  type SettingsSummary,
  stackSeries,
  summarizeSettings,
  tallestDay
} from '@/lib/category-incidence';
import {
  type ComparisonPlace,
  type ComparisonRuns,
  seedNote,
  seedPairing
} from '@/lib/comparison-pair';
import {
  type DailyIncidence,
  type HeatPlace,
  MAX_DAY_COLUMNS,
  planDays
} from '@/lib/daily-incidence';
import type { DailyFailure } from '@/lib/daily-incidence-client';
import { type DailyState, useDailyIncidence } from '@/lib/use-daily-incidence';
import SettingsStackChart, {
  type ChartMode,
  SettingsChangeChart,
  SettingsLegend,
  seriesColor
} from './settings-stack-chart';
import '@/styles/where-infections.css';

const MESSAGES: Record<DailyFailure, string> = {
  'no-grid': 'A by-day view is not available for these runs.',
  'no-days': 'A by-day view is not available for these runs.',
  'starts-late': 'A by-day view is not available for these runs.',
  'bad-places': 'A by-day view is not available for these runs.',
  'bad-frames': 'A by-day view is not available for these runs.',
  'too-long': `Runs longer than ${MAX_DAY_COLUMNS} days are not shown by day.`,
  decreasing:
    'The recorded counts of one of the runs go down from one day to the next, so no by-day view is shown.',
  mismatch:
    'The days of one of the runs do not add up to its whole-run counts, so no by-day view is shown.',
  inexact: 'The counts of one of the runs are too large to add up exactly.'
};

const MISSING = 'A by-day view is not available for these runs.';

function count(value: number): string {
  return value.toLocaleString('en-US');
}

function toCatalog(places: readonly ComparisonPlace[]): HeatPlace[] {
  return places.map((place) => ({
    id: place.id,
    label: place.label,
    category: place.category
  }));
}

// What the headline says about the two runs: the totals, home against places,
// and the setting that dropped most.
function headline(
  reference: SettingsSummary,
  primary: SettingsSummary,
  changes: readonly SettingChange[],
  withHome: boolean
): string {
  const total = formatChange(primary.total - reference.total);
  const percent = formatPercentChange(
    primary.total - reference.total,
    reference.total
  );
  const noun = primary.total === 1 ? 'new infection' : 'new infections';
  const what = withHome ? noun : `${noun} in places`;
  const parts = [
    // The time window above does not narrow this section, so it says so.
    `Over the whole run: ${count(primary.total)} ${what} with interventions against ${count(reference.total)} in the baseline (${total}${percent ? `, ${percent}` : ''}).`
  ];
  let biggestDrop: SettingChange | null = null;
  for (const row of changes) {
    if (row.key === 'home' || row.change >= 0) continue;
    if (biggestDrop === null || row.change < biggestDrop.change) {
      biggestDrop = row;
    }
  }
  if (biggestDrop) {
    parts.push(
      `The biggest drop among places was in ${biggestDrop.label} (${formatChange(biggestDrop.change)}).`
    );
  }
  return parts.join(' ');
}

function Loaded({
  reference,
  primary,
  places,
  notes
}: {
  reference: DailyIncidence;
  primary: DailyIncidence;
  places: readonly ComparisonPlace[];
  notes: readonly string[];
}) {
  const [mode, setMode] = useState<ChartMode>('counts');
  const catalog = useMemo(() => toCatalog(places), [places]);
  // Home is compared only when BOTH runs record it. If one does not, its home
  // infections are unknown, not zero: leaving them out of both keeps the
  // runs comparable instead of showing the other run's whole home count as a
  // change.
  const withHome = reference.hasHome && primary.hasHome;
  const referenceSummary = useMemo(
    () =>
      summarizeSettings(
        withHome ? reference : { ...reference, hasHome: false },
        catalog
      ),
    [reference, catalog, withHome]
  );
  const primarySummary = useMemo(
    () =>
      summarizeSettings(
        withHome ? primary : { ...primary, hasHome: false },
        catalog
      ),
    [primary, catalog, withHome]
  );
  const changes = useMemo(
    () => compareSettings(referenceSummary, primarySummary),
    [referenceSummary, primarySummary]
  );
  const plan = useMemo(
    () => chooseSeries([referenceSummary, primarySummary]),
    [referenceSummary, primarySummary]
  );
  const referenceSeries = useMemo(
    () => stackSeries(referenceSummary, plan),
    [referenceSummary, plan]
  );
  const primarySeries = useMemo(
    () => stackSeries(primarySummary, plan),
    [primarySummary, plan]
  );
  const differences = useMemo(
    () => changeSeries(referenceSeries, primarySeries),
    [referenceSeries, primarySeries]
  );
  // One axis for both charts, with evenly spaced marks.
  const yMax = useMemo(
    () => countAxisTop(tallestDay(referenceSeries, primarySeries)),
    [referenceSeries, primarySeries]
  );

  if (!changes || !differences) {
    return (
      <div className="hotspot_empty">
        These two runs do not cover the same days, so they cannot be compared by
        day.
      </div>
    );
  }
  if (referenceSummary.total === 0 && primarySummary.total === 0) {
    return (
      <div className="hotspot_empty">
        {withHome
          ? 'Neither run recorded any new infections.'
          : 'Neither run recorded any new infections in places.'}
      </div>
    );
  }

  const text = headline(referenceSummary, primarySummary, changes, withHome);
  // A chart's accessible name says what its bars are and what its total counts.
  const chartSummary = (title: string, total: number) =>
    `${title}: new infections${withHome ? '' : ' in places'} by day, stacked by setting${mode === 'share' ? ' as shares of each day' : ''}. ${count(total)} in all.`;
  const changeByKey = new Map(changes.map((row) => [row.key, row]));
  const folded = new Set<string>(plan.folded);
  const restIndex = plan.keys.indexOf('rest');
  const colorOf = (key: string): string | null => {
    const index = plan.keys.indexOf(key as (typeof plan.keys)[number]);
    if (index >= 0) return seriesColor(index);
    if (folded.has(key) && restIndex >= 0) return seriesColor(restIndex);
    return null;
  };
  // Biggest baseline total first, the way the single-run table is ordered.
  const rows = rankRows(referenceSummary)
    .map((row) => changeByKey.get(row.key))
    .filter((row): row is SettingChange => row !== undefined);

  return (
    <>
      <p className="settings_headline">{text}</p>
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
      <div className="settings_pair">
        <SettingsStackChart
          title="Baseline"
          columns={reference.columns}
          series={referenceSeries}
          mode={mode}
          yMax={yMax}
          showLegend={false}
          summary={chartSummary('Baseline', referenceSummary.total)}
        />
        <SettingsStackChart
          title="With interventions"
          columns={primary.columns}
          series={primarySeries}
          mode={mode}
          yMax={yMax}
          showLegend={false}
          summary={chartSummary('With interventions', primarySummary.total)}
        />
      </div>
      <SettingsLegend series={referenceSeries} />
      <SettingsChangeChart
        title="Change by day: with interventions minus baseline"
        columns={primary.columns}
        series={differences}
        summary={`Change in new infections by day and setting. ${text}`}
      />
      <p className="hotspot_heatmap_note">
        Bars above the line are settings with more new infections than in the
        baseline on that day, bars below it have fewer.
      </p>
      <section
        className="hotspot_heatmap_scroll"
        aria-label="New infections by setting in the two runs, scrollable"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls sideways must be reachable from the keyboard
        tabIndex={0}
      >
        <table className="settings_table">
          <caption className="sr-only">
            New infections by setting over the whole run, baseline and with
            interventions
          </caption>
          <thead>
            <tr>
              <th scope="col">Setting</th>
              <th scope="col">Baseline</th>
              <th scope="col">With interventions</th>
              <th scope="col">Change</th>
              <th scope="col">Change %</th>
              <th scope="col">Places</th>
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
                  <td>{count(row.reference)}</td>
                  <td>{count(row.primary)}</td>
                  <td>{formatChange(row.change)}</td>
                  <td>{formatPercentChange(row.change, row.reference)}</td>
                  <td>{row.key === 'home' ? '' : count(row.places)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {!withHome && (
        <p className="hotspot_heatmap_note">
          At least one of the two runs does not record infections at home, so
          only places are compared.
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="hotspot_heatmap_note">
          {note}
        </p>
      ))}
    </>
  );
}

// How many frames the by-day view of a run downloads.
function framesOf(timesteps: readonly number[]): number {
  const planned = planDays(timesteps);
  return planned.ok ? planned.plan.hours.length : 0;
}

function combine(
  reference: DailyState,
  primary: DailyState,
  referenceFrames: number,
  primaryFrames: number
): DailyState {
  for (const state of [reference, primary]) {
    if (state.status === 'error') return state;
  }
  for (const state of [reference, primary]) {
    if (state.status === 'unavailable') return state;
  }
  if (reference.status === 'ready' && primary.status === 'ready') {
    return reference;
  }
  // A run that has finished stays counted, so the progress never goes back.
  const done = (state: DailyState, frames: number) =>
    state.status === 'ready'
      ? frames
      : state.status === 'loading'
        ? state.done
        : 0;
  return {
    status: 'loading',
    done: done(reference, referenceFrames) + done(primary, primaryFrames),
    total: referenceFrames + primaryFrames
  };
}

function statusText(state: DailyState): string {
  switch (state.status) {
    case 'loading':
      return 'Loading the days of both runs…';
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

// "Where infections happen" for a comparison: the baseline and the run with
// interventions, by day and by setting, and the difference between them. It
// loads the by-day frames of BOTH runs, only when the section is opened.
export default function WhereInfectionsCompare({
  runs
}: {
  // Runs that have already been checked as comparable.
  runs: ComparisonRuns;
}) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const bodyId = useId();
  const { primary, reference } = runs;
  const { state: referenceState, retry: retryReference } = useDailyIncidence({
    enabled: open,
    simId: reference.simId,
    timesteps: reference.timesteps,
    places: reference.places,
    wholeRun: reference.incidence
  });
  const { state: primaryState, retry: retryPrimary } = useDailyIncidence({
    enabled: open,
    simId: primary.simId,
    timesteps: primary.timesteps,
    places: primary.places,
    wholeRun: primary.incidence
  });
  // Without the whole-run counts of both runs the days cannot be checked, and
  // nothing is loaded.
  const noCounts = reference.incidence === null || primary.incidence === null;
  const state = combine(
    referenceState,
    primaryState,
    framesOf(reference.timesteps),
    framesOf(primary.timesteps)
  );
  const notes = useMemo(
    () => [seedNote(seedPairing(reference.metadata, primary.metadata))],
    [reference.metadata, primary.metadata]
  );
  const retry = () => {
    if (referenceState.status === 'error') retryReference();
    if (primaryState.status === 'error') retryPrimary();
  };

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
      <output className="sr-only">
        {open ? (noCounts ? MISSING : statusText(state)) : ''}
      </output>
      {open && noCounts && <div className="hotspot_empty">{MISSING}</div>}
      {open && !noCounts && (
        <div
          id={bodyId}
          className="hotspot_heatmap_body"
          aria-busy={state.status === 'loading'}
        >
          {state.status === 'loading' && (
            <div className="hotspot_empty" aria-hidden="true">
              {/* A share, not a count of days: each run's frame at hour 0 is
                  downloaded too. */}
              {state.total > 0
                ? `Loading the days of both runs… ${Math.floor((state.done * 100) / state.total)}%`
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
          {referenceState.status === 'ready' &&
            primaryState.status === 'ready' && (
              <Loaded
                reference={referenceState.daily}
                primary={primaryState.daily}
                places={primary.places}
                notes={notes}
              />
            )}
        </div>
      )}
    </section>
  );
}
