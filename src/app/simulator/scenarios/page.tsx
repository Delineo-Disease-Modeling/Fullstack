'use client';

import { ArrowLeft } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import ScenarioCurves from '@/components/scenario-curves';
import ScenarioRunTable from '@/components/scenario-run-table';
import ScenarioZonePicker from '@/components/scenario-zone-picker';
import ScenarioStripChart from '@/components/scenario-strip-chart';
import Button from '@/components/ui/button';
import {
  commonFacts,
  formatDuration,
  formatInfectedAtStart,
  formatPeopleSimulated,
  groupRuns,
  PAGE_STEP,
  parseScenarioTarget,
  type RunSummary,
  rowTitles,
  targetKey,
  variesAcross
} from '@/lib/scenario-runs';
import { type EntryState, useScenarioRuns } from '@/lib/use-scenario-runs';
import '@/styles/simulator.css';
import '@/styles/scenarios.css';

const WHY: Record<'processing' | 'unreadable' | 'error', string> = {
  processing: 'Still being processed.',
  unreadable:
    'Its data is incomplete, or it does not say how many people were infected at the start.',
  error: 'It could not be loaded.'
};

function Status({
  label,
  error = false
}: {
  label: string;
  error?: boolean;
}) {
  return (
    <div className="sim_container sim_run_container">
      <div className="sim_run_status">
        <p className={`sim_run_status_label ${error ? 'is-error' : ''}`}>
          {label}
        </p>
      </div>
    </div>
  );
}

function Scenarios() {
  const router = useRouter();
  const params = useSearchParams();
  const target = useMemo(
    () => parseScenarioTarget(params.get('zone'), params.get('runs')),
    [params]
  );
  // How far "Show more" was taken, and for which zone: the page stays mounted
  // when the address changes, and another zone starts at its first page.
  const [paged, setPaged] = useState({ key: '', count: PAGE_STEP });
  const key = targetKey(target);
  const more = paged.key === key ? paged.count : PAGE_STEP;
  // Runs named in the address are all read (at most MAX_EXPLICIT_RUNS); a zone's
  // saved runs are read newest first, PAGE_STEP at a time.
  const limit = target.kind === 'runs' ? target.simIds.length : more;
  const { phase, message, zone, saved, shown, entries, retry } =
    useScenarioRuns(target, limit);

  const { summaries, unread, reading, groups } = useMemo(() => {
    const read: RunSummary[] = [];
    const notRead: { simId: number; entry: EntryState }[] = [];
    let waiting = 0;
    for (const run of shown) {
      const entry = entries[run.simId];
      if (!entry || entry.status === 'loading') {
        waiting += 1;
      } else if (entry.status === 'ready') {
        read.push(entry.summary);
      } else {
        notRead.push({ simId: run.simId, entry });
      }
    }
    return {
      summaries: read,
      unread: notRead,
      reading: waiting,
      groups: groupRuns(read)
    };
  }, [shown, entries]);
  const titles = useMemo(
    () => rowTitles(groups, variesAcross(groups)),
    [groups]
  );
  const common = commonFacts(groups);
  // Runs whose interventions are not recorded are not counted as a setting.
  const settingsCount = groups.filter((group) => group.steps !== null).length;

  if (phase === 'idle') {
    // Idle is also the first render of a named zone or runs; the picker there
    // would flash and ask the site for its zone list.
    if (target.kind !== 'none') return <Status label="Loading..." />;
    return (
      <div className="sim_container sim_run_container">
        <div className="sim_run_shell">
          <ScenarioZonePicker />
        </div>
      </div>
    );
  }
  if (phase === 'error') {
    return <Status label={message ?? 'The runs could not be loaded.'} error />;
  }
  if (phase === 'listing') {
    return <Status label="Loading the runs of this zone..." />;
  }

  const title = zone?.name ?? 'Compare saved runs';
  const facts: string[] = [];
  facts.push(
    shown.length < saved.length
      ? `${shown.length} of ${saved.length} runs`
      : `${saved.length} ${saved.length === 1 ? 'run' : 'runs'}`
  );
  if (summaries.length > 0) {
    if (settingsCount > 0) {
      facts.push(
        `${settingsCount} ${settingsCount === 1 ? 'setting' : 'settings'}`
      );
    }
    if (common.lengthHours !== null) {
      facts.push(formatDuration(common.lengthHours));
    }
    if (common.virus !== null) facts.push(common.virus);
    if (common.seeded !== null) facts.push(formatInfectedAtStart(common.seeded));
    if (common.population !== null) {
      facts.push(formatPeopleSimulated(common.population));
    }
  }

  return (
    <div className="sim_container sim_run_container">
      <div className="sim_run_shell">
        <header className="sim_run_header">
          <div className="sim_run_title_group">
            <span className="sim_run_kicker">
              {target.kind === 'zone' ? 'Saved runs of a zone' : 'Runs'}
            </span>
            <h1 className="sim_run_title">{title}</h1>
            <div className="sim_run_meta">
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
            </div>
          </div>
          <div className="sim_run_header_actions">
            <Button
              variant="secondary"
              className="sim_return_button"
              onClick={() => router.push('/simulator')}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>New setup</span>
            </Button>
          </div>
        </header>

        {saved.length === 0 && (
          <section className="sim_run_panel scenario_panel">
            <p className="scenario_lead">
              This zone has no saved runs. Runs that are not saved are not
              listed; name them in the web address with{' '}
              <code>?runs=</code>.
            </p>
          </section>
        )}

        {reading > 0 && (
          <output className="scenario_progress">
            Read {summaries.length} of {shown.length}{' '}
            {shown.length === 1 ? 'run' : 'runs'}...
          </output>
        )}

        {groups.length > 0 && (
          <>
            <section className="sim_run_panel scenario_panel">
              <div>
                <span className="sim_run_section_kicker">New infections</span>
                <h2 className="sim_run_section_title">
                  Every run, grouped by settings
                </h2>
              </div>
              <ScenarioStripChart
                groups={groups}
                titles={titles}
                zoneChecked={target.kind === 'zone'}
              />
            </section>
            <section className="sim_run_panel scenario_panel">
              <div>
                <span className="sim_run_section_kicker">Over time</span>
                <h2 className="sim_run_section_title">
                  How the infections grew in each setting
                </h2>
              </div>
              <ScenarioCurves
                groups={groups}
                titles={titles}
                zoneChecked={target.kind === 'zone'}
              />
            </section>
            <section className="sim_run_panel scenario_panel">
              <div>
                <span className="sim_run_section_kicker">Table</span>
                <h2 className="sim_run_section_title">The same runs in numbers</h2>
              </div>
              <ScenarioRunTable groups={groups} titles={titles} />
            </section>
          </>
        )}

        {unread.length > 0 && (
          <section className="sim_run_panel scenario_panel">
            <h2 className="sim_run_section_title">
              {unread.length} {unread.length === 1 ? 'run' : 'runs'} not shown
            </h2>
            <ul className="scenario_unread">
              {unread.map(({ simId, entry }) => (
                <li key={simId}>
                  <a href={`/simulator/${simId}`}>Run {simId}</a>:{' '}
                  {entry.status === 'error' ? entry.message : WHY[entry.status as 'processing' | 'unreadable']}
                </li>
              ))}
            </ul>
            {unread.some(
              ({ entry }) =>
                entry.status === 'error' || entry.status === 'processing'
            ) && (
              <Button variant="secondary" onClick={retry}>
                Try again
              </Button>
            )}
          </section>
        )}

        {saved.length > shown.length && (
          <div className="scenario_more">
            <p className="scenario_muted">
              Showing the newest {shown.length} of {saved.length} runs.
            </p>
            <Button
              variant="secondary"
              onClick={() => setPaged({ key, count: more + PAGE_STEP })}
            >
              Show {Math.min(PAGE_STEP, saved.length - shown.length)} more
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ScenariosPage() {
  return (
    <Suspense fallback={<Status label="Loading..." />}>
      <Scenarios />
    </Suspense>
  );
}
