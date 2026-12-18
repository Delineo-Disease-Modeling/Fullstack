'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  type TooltipContentProps,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  dayShares,
  formatChange,
  formatShare,
  type SeriesKey,
  type StackSeries
} from '@/lib/category-incidence';
import { type DayColumn, describeColumn } from '@/lib/daily-incidence';

// The first seven slots of the reference categorical palette (light mode), in
// its fixed order. Checked with the palette validator on white (all gates
// pass; three of the seven are under 3:1 against white, so the numbers are
// always written out as well, in the table under the chart and in the
// tooltip). A plan never has more than seven series.
export const SERIES_COLORS = [
  '#2a78d6',
  '#eb6834',
  '#1baf7a',
  '#eda100',
  '#e87ba4',
  '#008300',
  '#6250d6'
] as const;

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length];
}

export type ChartMode = 'counts' | 'share';

type ChartRow = {
  day: string;
  full: string;
  // What the bars are drawn from: counts, or percent of the day.
  values: Record<string, number>;
  counts: Record<string, number>;
  total: number;
};

function buildRows(
  columns: readonly DayColumn[],
  series: readonly StackSeries[],
  mode: ChartMode
): ChartRow[] {
  const shares = dayShares(series);
  return columns.map((column, index) => {
    const described = describeColumn(column);
    const values: Record<string, number> = {};
    const counts: Record<string, number> = {};
    let total = 0;
    series.forEach((entry, seriesIndex) => {
      const count = entry.perDay[index] ?? 0;
      counts[entry.key] = count;
      values[entry.key] =
        mode === 'share' ? shares[seriesIndex][index] * 100 : count;
      total += count;
    });
    return {
      day: described.label,
      full: described.full,
      values,
      counts,
      total
    };
  });
}

function StackTooltip({
  active,
  payload,
  mode,
  series
}: TooltipContentProps & {
  mode: ChartMode;
  series: readonly StackSeries[];
}) {
  const row = payload?.[0]?.payload as ChartRow | undefined;
  if (!active || !row) return null;
  // Top of the stack first, the way the bars read.
  const entries = series
    .map((entry, index) => ({ entry, index }))
    .reverse()
    .filter(({ entry }) => row.counts[entry.key] > 0);
  return (
    <div className="settings_tooltip">
      <div className="settings_tooltip_title">{row.full}</div>
      {entries.map(({ entry, index }) => (
        <div key={entry.key} className="settings_tooltip_row">
          <span
            className="settings_tooltip_key"
            style={{ backgroundColor: seriesColor(index) }}
            aria-hidden="true"
          />
          <strong>{row.counts[entry.key].toLocaleString('en-US')}</strong>
          {mode === 'share' && (
            <span>({formatShare(row.counts[entry.key], row.total)})</span>
          )}
          <span className="settings_tooltip_name">{entry.label}</span>
        </div>
      ))}
      <div className="settings_tooltip_total">
        {row.total.toLocaleString('en-US')} new{' '}
        {row.total === 1 ? 'infection' : 'infections'}
      </div>
    </div>
  );
}

// New infections by day, stacked by setting. Series arrive in stack order,
// bottom first; colours follow the position in that order.
export default function SettingsStackChart({
  columns,
  series,
  mode,
  summary,
  title,
  yMax,
  showLegend = true
}: {
  columns: readonly DayColumn[];
  series: readonly StackSeries[];
  mode: ChartMode;
  // One sentence for the chart's accessible name; the numbers are in the table.
  summary: string;
  // A heading above the chart, when there are several charts.
  title?: string;
  // The top of the count axis. Charts that are compared share one value, so
  // that equal bars are equally tall; without it the axis fits the data.
  yMax?: number;
  showLegend?: boolean;
}) {
  const rows = buildRows(columns, series, mode);
  // Only the last column can be shorter than a day; the caption must say so.
  const last = columns[columns.length - 1];
  return (
    <div className="settings_chart">
      {title && <h4 className="settings_chart_title">{title}</h4>}
      <div role="img" aria-label={summary} className="settings_chart_plot">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart
            data={rows}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="#e1e0d9" />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={{ stroke: '#c3c2b7' }}
              interval="preserveStartEnd"
              minTickGap={6}
              tick={{ fontSize: 11, fill: '#898781' }}
            />
            <YAxis
              width={mode === 'share' ? 40 : 44}
              tickLine={false}
              axisLine={false}
              domain={mode === 'share' ? [0, 100] : [0, yMax ?? 'auto']}
              // The parts of a day can add up to 100.00000000000001, which
              // would stretch the axis and leave 90% and 100% crowded.
              allowDataOverflow={mode === 'share'}
              // Infections are whole people: no "0.25" on a chart of one.
              allowDecimals={false}
              tickFormatter={(value: number) =>
                mode === 'share' ? `${Math.round(value)}%` : String(value)
              }
              tick={{ fontSize: 11, fill: '#898781' }}
            />
            <Tooltip
              cursor={{ fill: 'rgba(31, 41, 55, 0.06)' }}
              content={(props: TooltipContentProps) => (
                <StackTooltip {...props} mode={mode} series={series} />
              )}
            />
            {series.map((entry, index) => (
              <Bar
                key={entry.key}
                name={entry.label}
                dataKey={(row: ChartRow) => row.values[entry.key]}
                stackId="settings"
                fill={seriesColor(index)}
                stroke="#ffffff"
                strokeWidth={1}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="settings_chart_axis">
        {last?.partial
          ? `Day of the run (24 simulated hours each; day ${last.index + 1} has only ${last.hours})`
          : 'Day of the run (24 simulated hours each)'}
      </p>
      {showLegend && <SettingsLegend series={series} />}
    </div>
  );
}

// The colour key of a chart; shared by charts that use the same series.
export function SettingsLegend({ series }: { series: readonly StackSeries[] }) {
  return (
    <ul className="settings_legend" aria-label="Settings in the chart">
      {series.map((entry, index) => (
        <li key={entry.key as SeriesKey} className="settings_legend_item">
          <span
            className="settings_swatch"
            style={{ backgroundColor: seriesColor(index) }}
            aria-hidden="true"
          />
          {entry.label}
        </li>
      ))}
    </ul>
  );
}

function ChangeTooltip({
  active,
  payload,
  series
}: TooltipContentProps & { series: readonly StackSeries[] }) {
  const row = payload?.[0]?.payload as ChartRow | undefined;
  if (!active || !row) return null;
  const entries = series
    .map((entry, index) => ({ entry, index }))
    .reverse()
    .filter(({ entry }) => row.counts[entry.key] !== 0);
  return (
    <div className="settings_tooltip">
      <div className="settings_tooltip_title">{row.full}</div>
      {entries.length === 0 && (
        // "All other settings" can hide one gain and one loss that cancel.
        <div className="settings_tooltip_name">
          No net change in the groups shown
        </div>
      )}
      {entries.map(({ entry, index }) => (
        <div key={entry.key} className="settings_tooltip_row">
          <span
            className="settings_tooltip_key"
            style={{ backgroundColor: seriesColor(index) }}
            aria-hidden="true"
          />
          <strong>{formatChange(row.counts[entry.key])}</strong>
          <span className="settings_tooltip_name">{entry.label}</span>
        </div>
      ))}
      <div className="settings_tooltip_total">
        Net change {formatChange(row.total)}
      </div>
    </div>
  );
}

// The day by day difference (with interventions minus baseline), stacked by
// setting: bars above the zero line are settings with MORE infections than in
// the baseline, bars below it have fewer. `series` is the change of each
// series of one plan (changeSeries), in the same order as the charts it sits
// under so that the colours match.
export function SettingsChangeChart({
  columns,
  series,
  title,
  summary
}: {
  columns: readonly DayColumn[];
  series: readonly StackSeries[];
  title: string;
  summary: string;
}) {
  const rows = buildRows(columns, series, 'counts');
  return (
    <div className="settings_chart">
      <h4 className="settings_chart_title">{title}</h4>
      <div role="img" aria-label={summary} className="settings_chart_plot">
        <ResponsiveContainer width="100%" height={220}>
          <BarChart
            data={rows}
            stackOffset="sign"
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="#e1e0d9" />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={6}
              tick={{ fontSize: 11, fill: '#898781' }}
            />
            <YAxis
              width={44}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              tickFormatter={(value: number) => formatChange(value)}
              tick={{ fontSize: 11, fill: '#898781' }}
            />
            <ReferenceLine y={0} stroke="#c3c2b7" />
            <Tooltip
              cursor={{ fill: 'rgba(31, 41, 55, 0.06)' }}
              content={(props: TooltipContentProps) => (
                <ChangeTooltip {...props} series={series} />
              )}
            />
            {series.map((entry, index) => (
              <Bar
                key={entry.key}
                name={entry.label}
                dataKey={(row: ChartRow) => row.values[entry.key]}
                stackId="change"
                fill={seriesColor(index)}
                stroke="#ffffff"
                strokeWidth={1}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
