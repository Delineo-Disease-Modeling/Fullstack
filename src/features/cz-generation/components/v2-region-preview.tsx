'use client';

import dynamic from 'next/dynamic';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  startV2MapPreparation,
  startV2AgentGeneration,
  startV2PopulationPreparation,
  startV2RegionPreview
} from '@/features/cz-generation/api';
import type {
  V2CensusPreparation,
  V2MapPreparation,
  V2AgentGeneration,
  V2RegionPreview
} from '@/features/cz-generation/types';

import { useV2Job, waitForJob } from '../hooks/use-v2-job';
import { V2MapDownloadsSummary, V2MapSummary } from './v2-map-summary';
import { V2PopulationSummary } from './v2-population-summary';

const CBGMap = dynamic(() => import('@/components/cbg-map'), { ssr: false });
const ignoreMapClick = () => {};

function formatCoverage(value: number | null) {
  return value === null ? 'No external jobs' : `${(value * 100).toFixed(1)}%`;
}

export function V2RegionPreviewPanel() {
  const [zipCode, setZipCode] = useState('');
  const [coveragePercent, setCoveragePercent] = useState('5');
  const [previewId, setPreviewId] = useState<number | null>(null);
  const censusJob = useV2Job<V2CensusPreparation>('census');
  const mapJob = useV2Job<V2MapPreparation>('places');
  const agentsJob = useV2Job<V2AgentGeneration>('agents');
  const census = censusJob.result;
  const preparing = censusJob.running || mapJob.running || agentsJob.running;
  const [allowIncompleteMap, setAllowIncompleteMap] = useState(false);
  const ready =
    !!censusJob.result &&
    !!mapJob.result &&
    !mapJob.error &&
    (mapJob.result.complete || allowIncompleteMap);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<V2RegionPreview | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);
  const styles = useMemo(() => {
    const core = new Set(result?.region_metadata.core_cbgs);
    return new Map(
      (result?.cluster || []).map((cbg) => [
        cbg,
        {
          fillColor: core.has(cbg) ? '#2563eb' : '#d97706',
          lineColor: core.has(cbg) ? '#1e40af' : '#92400e'
        }
      ])
    );
  }, [result]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || preparing) return;
    if (!/^[0-9]{5}$/.test(zipCode)) {
      setError('Enter a five-digit ZIP code.');
      return;
    }
    const coverage = Number(coveragePercent);
    if (
      !coveragePercent.trim() ||
      !Number.isFinite(coverage) ||
      coverage < 0 ||
      coverage > 100
    ) {
      setError('Enter a coverage percentage from 0 to 100.');
      return;
    }
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError('');
    setResult(null);
    setPreviewId(null);
    resetPreparation();
    setStatus('Starting region preview...');
    setProgress(0);
    try {
      const kickoff = await startV2RegionPreview(
        zipCode,
        coverage,
        controller.signal
      );
      if (
        !Number.isInteger(kickoff.clustering_id) ||
        kickoff.clustering_id <= 0
      ) {
        throw new Error('No region preview job ID was returned.');
      }
      const preview = await waitForJob<V2RegionPreview>(
        kickoff.clustering_id,
        controller.signal,
        (message, value) => {
          setStatus(message);
          setProgress(Math.min(100, Math.max(0, value)));
        },
        'region'
      );
      if (!controller.signal.aborted) {
        setResult(preview);
        setPreviewId(kickoff.clustering_id);
      }
    } catch (caught) {
      if (!controller.signal.aborted)
        setError(
          caught instanceof Error ? caught.message : 'Region preview failed.'
        );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function resetPreparation() {
    setAllowIncompleteMap(false);
    censusJob.reset();
    mapJob.reset();
    agentsJob.reset();
  }

  function prepareCensus() {
    if (previewId)
      void censusJob.run((signal) =>
        startV2PopulationPreparation(previewId, 42, signal)
      );
  }

  function prepareMap() {
    setAllowIncompleteMap(false);
    agentsJob.reset();
    if (previewId)
      void mapJob.run(
        (signal) => startV2MapPreparation(previewId, signal),
        true
      );
  }

  function confirmRegion() {
    if (!previewId || loading || preparing) return;
    prepareCensus();
    prepareMap();
  }

  function generateAgents() {
    if (!ready || preparing || !censusJob.id || !mapJob.id) return;
    const censusId = censusJob.id,
      placesId = mapJob.id;
    void agentsJob.run((signal) =>
      startV2AgentGeneration(censusId, placesId, allowIncompleteMap, signal)
    );
  }

  const metadata = result?.region_metadata;
  return (
    <div className="czgen_page">
      <div className="czgen_header">
        <h1 className="czgen_title">Generate a Convenience Zone</h1>
        <p className="czgen_lede">
          Start with a ZIP code and preview its Census block groups and major
          work connections.
        </p>
      </div>
      <div className="v2-region-workspace">
        <aside className="v2-region-settings" aria-label="Region configuration">
          <form onSubmit={submit} className="czgen_panel flex flex-col gap-4">
            <label className="czgen_field_label" htmlFor="v2-zip">
              ZIP code
            </label>
            <input
              id="v2-zip"
              className="formfield w-full"
              value={zipCode}
              inputMode="numeric"
              autoComplete="postal-code"
              pattern="[0-9]{5}"
              maxLength={5}
              required
              placeholder="21550"
              disabled={loading || preparing}
              onChange={(event) => {
                setZipCode(event.target.value);
                setResult(null);
                setPreviewId(null);
                resetPreparation();
                setError('');
              }}
            />
            <div className="flex flex-col gap-1">
              <label className="czgen_field_label" htmlFor="v2-coverage">
                Commuting coverage (%)
              </label>
              <input
                id="v2-coverage"
                className="formfield w-full"
                type="number"
                min={0}
                max={100}
                step="any"
                required
                value={coveragePercent}
                disabled={loading || preparing}
                aria-describedby="v2-coverage-help"
                onChange={(event) => {
                  setCoveragePercent(event.target.value);
                  setResult(null);
                  setPreviewId(null);
                  resetPreparation();
                  setError('');
                }}
              />
              <p id="v2-coverage-help" className="text-sm">
                Target share of regional commuting jobs in each direction. Lower
                values select fewer block groups; 0% keeps only the ZIP core.
              </p>
            </div>
            <p>
              Includes whole Census block groups covering the ZIP area, then
              adds the strongest regional work connections in each direction.
            </p>
            <button
              type="submit"
              disabled={loading || preparing}
              className="rounded bg-blue-700 p-3 text-white disabled:opacity-50"
            >
              {loading ? 'Preparing region...' : 'Preview region'}
            </button>
            {loading && (
              <output>
                <p>{status}</p>
                <progress className="w-full" value={progress} max={100} />
              </output>
            )}
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
          </form>
          <section
            className="czgen_panel v2-region-summary"
            aria-label="Population preparation"
          >
            <p>
              Confirm the previewed block groups to prepare population and map.
            </p>
            <button
              type="button"
              onClick={confirmRegion}
              disabled={
                !previewId ||
                loading ||
                preparing ||
                !!census ||
                !!mapJob.result
              }
              className="czgen_btn czgen_btn--primary"
            >
              {preparing
                ? 'Preparing inputs...'
                : census || mapJob.result
                  ? 'Selection confirmed'
                  : 'Confirm region'}
            </button>
            {[
              {
                title: 'Population inputs',
                job: censusJob,
                retry: prepareCensus
              },
              { title: 'Map inputs', job: mapJob, retry: prepareMap },
              { title: 'Agents', job: agentsJob, retry: generateAgents }
            ].map(
              ({ title, job, retry }) =>
                (job.running || job.result || job.error) && (
                  <div key={title}>
                    <strong>{title}</strong>
                    <output aria-live="polite">
                      <p>{job.message}</p>
                      {job.running && (
                        <progress
                          className="w-full"
                          value={job.progress}
                          max={100}
                        />
                      )}
                    </output>
                    {job.logs.length > 0 && (
                      <details>
                        <summary>Activity</summary>
                        <p className="whitespace-pre-line">
                          {job.logs.join('\n')}
                        </p>
                      </details>
                    )}
                    {job.error && (
                      <>
                        <p role="alert" className="czgen_error">
                          {job.error}
                        </p>
                        <button
                          type="button"
                          onClick={retry}
                          disabled={job.running}
                          className="czgen_btn"
                        >
                          Retry {title.toLowerCase()}
                        </button>
                      </>
                    )}
                  </div>
                )
            )}
            {(census || mapJob.result) && (
              <>
                <p>
                  {ready
                    ? 'Population and map inputs are ready. Review the summaries before generating agents.'
                    : mapJob.result &&
                        !mapJob.result.complete &&
                        !mapJob.running
                      ? 'Map preparation is incomplete. Retry missing tiles or explicitly accept incomplete data.'
                      : 'Waiting for both population and map inputs.'}
                </p>
                {mapJob.result && !mapJob.result.complete && (
                  <>
                    <button
                      type="button"
                      onClick={prepareMap}
                      disabled={preparing}
                      className="czgen_btn"
                    >
                      Retry missing tiles
                    </button>
                    <label className="flex gap-2">
                      <input
                        type="checkbox"
                        checked={allowIncompleteMap}
                        disabled={
                          preparing || !!mapJob.error || !!agentsJob.result
                        }
                        onChange={(event) =>
                          setAllowIncompleteMap(event.target.checked)
                        }
                      />
                      Continue with incomplete map data
                    </label>
                    <p className="text-sm">
                      Missing residential locations will use sampled positions.
                      Workplace assignments may be missing or concentrated among
                      the remaining mapped places.
                    </p>
                  </>
                )}
                <button
                  type="button"
                  onClick={generateAgents}
                  disabled={!ready || preparing || !!agentsJob.result}
                  className="czgen_btn czgen_btn--primary"
                >
                  {agentsJob.running
                    ? 'Generating agents...'
                    : agentsJob.result
                      ? 'Agents generated'
                      : 'Generate agents'}
                </button>
              </>
            )}
          </section>
        </aside>
        <section
          className="v2-region-results"
          aria-label="Region preview and results"
        >
          <div className="czgen_map v2-region-map">
            {result ? (
              <CBGMap
                key={result.region_metadata.zip_code}
                cbgData={result.geojson}
                center={result.center}
                selectedCBGs={result.cluster}
                selectionStyleByCbg={styles}
                editingEnabled={false}
                onCBGClick={ignoreMapClick}
                onMapBackgroundClick={ignoreMapClick}
              />
            ) : (
              <div className="v2-region-empty">
                <strong>Region Preview</strong>
                <p>Your region map will appear here</p>
              </div>
            )}
          </div>
          {result && metadata && (
            <div className="czgen_panel v2-region-summary">
              <h3 className="v2-region-heading">Region results</h3>
              <p>
                <strong>{result.size.toLocaleString()}</strong> estimated
                residents · {result.cluster.length} CBGs
              </p>
              <p>
                <span className="text-blue-700">
                  Blue: {metadata.core_cbgs.length} core CBGs
                </span>
                <br />
                <span className="text-amber-700">
                  Amber: {metadata.added_cbgs.length} expanded CBGs
                </span>
              </p>
              <p>
                Target coverage: {formatCoverage(metadata.coverage.target)}
                <br />
                Inbound coverage:{' '}
                {formatCoverage(metadata.coverage.inbound_achieved)}
                <br />
                Outbound coverage:{' '}
                {formatCoverage(metadata.coverage.outbound_achieved)}
              </p>
              <p className="text-sm">
                <strong>Regional commuting coverage</strong>
                <br />
                Core states and directly adjoining states:{' '}
                {metadata.sources.requested_workplace_states
                  .join(', ')
                  .toUpperCase()}
                .
                <br />
                Loaded workplace states:{' '}
                {metadata.sources.workplace_states.join(', ').toUpperCase()}.
                Only trips with both home and workplace in the selected region
                are included. Coverage percentages describe these regional trips
                in the loaded data, not all commuting connections.
              </p>
              {!!metadata.sources.unavailable_workplace_states?.length && (
                <p role="alert" className="text-amber-800">
                  Required {metadata.sources.lodes_year} files were unavailable
                  for:{' '}
                  {metadata.sources.unavailable_workplace_states
                    .join(', ')
                    .toUpperCase()}
                  . These workplace states are excluded from the coverage
                  calculation.
                </p>
              )}
              <p className="text-sm">
                ACS {metadata.sources.population_year} population estimates;
                LODES {metadata.sources.lodes_year} primary jobs. The region
                covers whole CBGs, not the exact ZIP boundary. Commuting
                connections can be geographically disconnected.
              </p>
            </div>
          )}
          {census && (
            <div className="czgen_panel">
              <V2PopulationSummary data={census} />
            </div>
          )}
          {mapJob.result && (
            <div className="czgen_panel">
              {(mapJob.running || mapJob.error) && (
                <p>
                  Previous map result —{' '}
                  {mapJob.running ? 'retry in progress' : 'retry failed'}.
                </p>
              )}
              <V2MapSummary data={mapJob.result} />
            </div>
          )}
          {agentsJob.result && (
            <div className="czgen_panel v2-region-summary">
              <h3 className="v2-region-heading">Agents generated</h3>
              {!agentsJob.result.map_complete && (
                <>
                  <p className="text-amber-800">
                    Generated with incomplete map data, explicitly accepted for
                    this run. Home placement and workplace assignments may be
                    affected.
                  </p>
                  <V2MapDownloadsSummary
                    downloads={agentsJob.result.map_downloads}
                  />
                </>
              )}
              <p>
                {agentsJob.result.summary.people_count.toLocaleString()} people
                · {agentsJob.result.summary.home_count.toLocaleString()}{' '}
                households / residences
              </p>
              <p>
                {agentsJob.result.summary.commute.workers.toLocaleString()}{' '}
                workers ·{' '}
                {agentsJob.result.summary.population.homes_from_osm.toLocaleString()}{' '}
                homes placed at mapped residential points ·{' '}
                {agentsJob.result.summary.population.homes_sampled.toLocaleString()}{' '}
                homes placed at sampled locations
              </p>
              <p>
                Workplace assignments:{' '}
                {agentsJob.result.summary.commute.poi.toLocaleString()} matched;{' '}
                {agentsJob.result.summary.commute.unmatched_no_osm.toLocaleString()}{' '}
                without a mapped employer;{' '}
                {agentsJob.result.summary.commute.out_of_zone.toLocaleString()}{' '}
                outside the region;{' '}
                {agentsJob.result.summary.commute.no_flows.toLocaleString()}{' '}
                without commuting flows.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
