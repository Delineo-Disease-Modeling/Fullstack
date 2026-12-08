'use client';
import { useEffect, useRef, useState } from 'react';
import { getClusteringProgressUrl } from '../api';

export function waitForJob<T>(
  id: number,
  signal: AbortSignal,
  onProgress: (message: string, progress: number) => void,
  stage: 'region' | 'census' | 'places' | 'agents' | 'town'
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Preview cancelled.'));
      return;
    }
    const events = new EventSource(getClusteringProgressUrl(id));
    let settled = false;
    let lastEventId = 0;
    let lastProgress = 0;
    let timeout: number | undefined;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      events.close();
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      callback();
    };
    const cancel = () => finish(() => reject(new Error('Preview cancelled.')));
    const resetTimeout = () => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(
        () =>
          finish(() =>
            reject(
              new Error(
                'No progress received for 15 minutes. Please retry; completed data preparation will be reused.'
              )
            )
          ),
        15 * 60 * 1000
      );
    };
    resetTimeout();
    signal.addEventListener('abort', cancel, { once: true });
    events.onerror = () =>
      onProgress(
        'Progress connection interrupted; reconnecting to the same job...',
        lastProgress
      );
    events.onmessage = (event) => {
      if (settled) return;
      try {
        const eventId = Number(event.lastEventId);
        if (eventId > 0 && eventId <= lastEventId) return;
        if (eventId > 0) lastEventId = eventId;
        const payload = JSON.parse(event.data);
        resetTimeout();
        if (payload.error) {
          finish(() =>
            reject(new Error(payload.message || 'Preparation failed.'))
          );
          return;
        }
        lastProgress = Number(payload.progress) || 0;
        onProgress(
          String(payload.message || 'Preparing data...'),
          lastProgress
        );
        if (payload.done) {
          const result = payload.result;
          const valid =
            stage === 'region'
              ? Array.isArray(result?.cluster) &&
                result.geojson?.features &&
                Number.isFinite(result.size) &&
                result.region_metadata?.method === 'v2'
              : stage === 'places'
                ? result?.stage === 'places' &&
                  Number.isFinite(result.summary?.place_count)
                : (stage === 'agents' || stage === 'town')
                  ? result?.stage === stage &&
                    (stage !== 'town' || (Number.isInteger(result.hours) && result.hours > 0)) &&
                    result.summary?.population &&
                    result.summary?.commute
                  : result?.stage === 'census_inputs' &&
                    Array.isArray(result.cluster) &&
                    Number.isFinite(result.summary?.cbg_count) &&
                    result.census?.sources;
          if (!valid)
            throw new Error(
              'The Algorithms service returned an invalid preparation result.'
            );
          finish(() => resolve(result as T));
        }
      } catch (error) {
        finish(() =>
          reject(
            error instanceof Error
              ? error
              : new Error('Invalid region response.')
          )
        );
      }
    };
  });
}

export function useV2Job<T>(stage: 'census' | 'places' | 'agents' | 'town') {
  const [state, setState] = useState<{
    id: number | null;
    result: T | null;
    running: boolean;
    error: string;
    message: string;
    progress: number;
    logs: string[];
  }>({
    id: null,
    result: null,
    running: false,
    error: '',
    message: '',
    progress: 0,
    logs: []
  });
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    active.current?.abort();
    setState({
      id: null,
      result: null,
      running: false,
      error: '',
      message: '',
      progress: 0,
      logs: []
    });
  }
  async function run(
    start: (signal: AbortSignal) => Promise<{ clustering_id: number }>,
    keepResult = false
  ) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState((previous) => ({
      ...previous,
      id: keepResult ? previous.id : null,
      result: keepResult ? previous.result : null,
      running: true,
      error: '',
      message: 'Starting preparation...',
      progress: 0,
      logs: []
    }));
    try {
      const { clustering_id: id } = await start(controller.signal);
      if (!Number.isInteger(id) || id <= 0)
        throw new Error('No job ID was returned.');
      const result = await waitForJob<T>(
        id,
        controller.signal,
        (message, progress) => {
          if (!controller.signal.aborted)
            setState((previous) => ({
              ...previous,
              message,
              progress: Math.max(0, Math.min(100, progress)),
              logs:
                previous.logs.at(-1) === message
                  ? previous.logs
                  : [...previous.logs.slice(-49), message]
            }));
        },
        stage
      );
      if (!controller.signal.aborted)
        setState((previous) => ({
          ...previous,
          id,
          result,
          running: false,
          error: '',
          message: previous.message,
          progress: 100
        }));
    } catch (error) {
      if (!controller.signal.aborted)
        setState((previous) => ({
          ...previous,
          running: false,
          message: 'Failed',
          error: error instanceof Error ? error.message : 'Preparation failed.'
        }));
    }
  }
  return { ...state, run, reset };
}
