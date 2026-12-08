'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Layer,
  Map as MapLibreMap,
  Popup,
  Source
} from 'react-map-gl/maplibre';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import type { FeatureCollection, Point } from 'geojson';
import { fetchV2Activity, type V2Activity } from '../api';
import 'maplibre-gl/dist/maplibre-gl.css';

const series = [
  { key: 'home', label: 'Home', color: '#64748b' },
  { key: 'work', label: 'Work', color: '#d97706' },
  { key: 'school', label: 'School', color: '#2563eb' },
  { key: 'other', label: 'Other places', color: '#059669' }
];
const hourLabel = (hour: number) =>
  `Day ${Math.floor(hour / 24) + 1} · ${String(hour % 24).padStart(2, '0')}:00`;

export default function V2ActivityView({ jobId }: { jobId: number }) {
  const [data, setData] = useState<V2Activity | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [index, setIndex] = useState(8);
  const [hover, setHover] = useState<{
    longitude: number;
    latitude: number;
    name: string;
    category: string;
    count: number;
  } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry explicitly reloads the same job after a failed request.
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    fetchV2Activity(jobId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setIndex(Math.min(8, result.frames.length - 1));
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setError(
            err instanceof Error ? err.message : 'Could not load activity.'
          );
      });
    return () => controller.abort();
  }, [jobId, retry]);
  const frame = data?.frames[index];
  const points = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: Object.entries(frame?.occupancy ?? {}).flatMap(
        ([id, count]) => {
          const location = data?.locations[id];
          return location
            ? [
                {
                  type: 'Feature' as const,
                  geometry: {
                    type: 'Point' as const,
                    coordinates: [location.longitude, location.latitude]
                  },
                  properties: { ...location, count }
                }
              ]
            : [];
        }
      )
    }),
    [data, frame]
  );
  const bounds = useMemo<
    [[number, number], [number, number]] | undefined
  >(() => {
    const locations = Object.values(data?.locations ?? {});
    if (!locations.length) return undefined;
    const lons = locations.map((p) => p.longitude),
      lats = locations.map((p) => p.latitude);
    return [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)]
    ];
  }, [data]);
  if (error)
    return (
      <div role="alert">
        {error}{' '}
        <button
          type="button"
          className="czgen_btn"
          onClick={() => setRetry((n) => n + 1)}
        >
          Retry
        </button>
      </div>
    );
  if (!data) return <p>Loading hourly activity…</p>;
  if (!frame) return <p>No hourly activity available.</p>;
  return (
    <div className="v2-region-summary">
      <h4 className="v2-region-heading">Hourly activity</h4>
      <div style={{ height: 240, minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data.frames}
            margin={{ top: 8, right: 12, bottom: 0, left: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="hour"
              type="number"
              domain={['dataMin', 'dataMax']}
              tickFormatter={(hour) => `${hour}h`}
            />
            <YAxis width={55} tickFormatter={(n) => n.toLocaleString()} />
            <Tooltip labelFormatter={(hour) => hourLabel(Number(hour))} />
            {series.map((s) => (
              <Area
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="activity"
                stroke={s.color}
                fill={s.color}
                fillOpacity={0.7}
                isAnimationActive={false}
              />
            ))}
            <ReferenceLine x={frame.hour} stroke="#0f172a" strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        {series.map((s) => (
          <span key={s.key}>
            <span style={{ color: s.color }}>●</span> {s.label}:{' '}
            {frame[
              s.key as 'home' | 'work' | 'school' | 'other'
            ].toLocaleString()}
          </span>
        ))}
      </div>
      <label htmlFor={`v2-activity-hour-${jobId}`}>
        {hourLabel(frame.hour)}
      </label>
      <input
        id={`v2-activity-hour-${jobId}`}
        aria-label="Activity hour"
        type="range"
        min={0}
        max={data.frames.length - 1}
        value={index}
        onChange={(event) => {
          setIndex(Number(event.target.value));
          setHover(null);
        }}
        className="w-full"
      />
      <div style={{ height: 360, borderRadius: 8, overflow: 'hidden' }}>
        <MapLibreMap
          key={jobId}
          initialViewState={
            bounds
              ? { bounds, fitBoundsOptions: { padding: 35, maxZoom: 13 } }
              : { longitude: -98, latitude: 39, zoom: 3 }
          }
          mapStyle="https://basemaps.cartocdn.com/gl/positron-gl-style/style.json"
          interactiveLayerIds={['v2-occupancy']}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(event) => {
            const feature = event.features?.[0];
            if (!feature || feature.geometry.type !== 'Point') {
              setHover(null);
              return;
            }
            setHover({
              longitude: feature.geometry.coordinates[0],
              latitude: feature.geometry.coordinates[1],
              name: String(feature.properties?.name),
              category: String(feature.properties?.category),
              count: Number(feature.properties?.count)
            });
          }}
        >
          <Source id="v2-occupancy-source" type="geojson" data={points}>
            <Layer
              id="v2-occupancy"
              type="circle"
              paint={{
                'circle-color': [
                  'match',
                  ['get', 'category'],
                  'home',
                  '#64748b',
                  'school',
                  '#2563eb',
                  'workplace',
                  '#d97706',
                  '#059669'
                ],
                'circle-radius': [
                  'interpolate',
                  ['linear'],
                  ['sqrt', ['get', 'count']],
                  1,
                  4,
                  40,
                  25
                ],
                'circle-opacity': 0.75,
                'circle-stroke-color': '#fff',
                'circle-stroke-width': 1
              }}
            />
          </Source>
          {hover && (
            <Popup
              longitude={hover.longitude}
              latitude={hover.latitude}
              closeButton={false}
              anchor="bottom"
            >
              <strong>{hover.name}</strong>
              <br />
              {hover.category} · {hover.count.toLocaleString()} people
            </Popup>
          )}
        </MapLibreMap>
      </div>
      <p className="text-sm">
        Homes grouped by CBG · Places colored by function · Circle size shows
        attendance
      </p>
    </div>
  );
}
