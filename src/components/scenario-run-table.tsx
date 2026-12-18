import Link from 'next/link';
import type { RunGroup, RunSummary } from '@/lib/scenario-runs';
import '@/styles/scenarios.css';
import { formatCount } from './scenario-strip-chart';

function formatDate(value: string | null): string {
  if (value === null) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US');
}

function peakText(run: RunSummary): string {
  if (run.peakInfected <= 0) return '—';
  const peak = `${formatCount(run.peakInfected)} on day ${(run.peakHour / 24).toFixed(1)}`;
  // "Last 24 hours" and not "last day": a run can end part of the way into one.
  return run.peakNotReached ? `${peak} (within the last 24 hours)` : peak;
}

function noteText(run: RunSummary): string {
  if (run.outcome === 'none') return 'No new infections';
  if (run.outcome === 'few') return 'Few new infections';
  return '';
}

// Every run on the page, in the order of the chart rows, with the same numbers
// as the dots.
export default function ScenarioRunTable({
  groups,
  titles
}: {
  groups: RunGroup[];
  // The title of every row, by group key.
  titles: ReadonlyMap<string, string>;
}) {
  return (
    <div className="scenario_table_wrap">
      <table className="scenario_table">
        <caption className="sr-only">
          Every run on this page with its settings, new infections, and the most
          people infected at once and on which day
        </caption>
        <thead>
          <tr>
            <th scope="col">Run</th>
            <th scope="col">Settings</th>
            <th scope="col" className="scenario_number">
              New infections
            </th>
            <th scope="col">Most infected at once</th>
            <th scope="col">Note</th>
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((group) =>
            group.runs.map((run) => (
              <tr key={run.simId}>
                <th scope="row">
                  <Link href={`/simulator/${run.simId}`} prefetch={false}>
                    Run {run.simId}
                  </Link>
                  {formatDate(run.createdAt) && (
                    <span className="scenario_muted">
                      {' '}
                      · {formatDate(run.createdAt)}
                    </span>
                  )}
                </th>
                <td>{titles.get(group.key) ?? ''}</td>
                <td className="scenario_number">
                  {formatCount(run.newInfections)}
                </td>
                <td>{peakText(run)}</td>
                <td className="scenario_muted">{noteText(run)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
