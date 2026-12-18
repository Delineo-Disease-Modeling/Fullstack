import type { InterventionMarker } from '@/lib/intervention-markers';

import '@/styles/intervention-note.css';

// The key to the numbered lines on an outcome chart: the lines carry only a
// number, and this list says at which hour each one is and what changes there.
export default function InterventionNote({
  markers
}: {
  markers: readonly InterventionMarker[];
}) {
  if (markers.length === 0) {
    return null;
  }

  const crowded = markers.some((marker) => marker.row === null);

  return (
    <>
      <ol
        className="intervention_note"
        aria-label="Interventions on this chart"
      >
        {markers.map((marker, index) => (
          <li className="intervention_note_item" key={marker.time}>
            <span className="intervention_note_number">{index + 1}</span>
            <span>
              {marker.time === 0 ? 'From the start' : `Hour ${marker.time}`}
              {/* The chart of one place begins when someone is first there; a
                  change before that is drawn at its left edge. */}
              {marker.time > 0 &&
                marker.at > marker.time &&
                ' (before this chart starts)'}
              {': '}
              {marker.text}
            </span>
          </li>
        ))}
      </ol>
      {crowded && (
        <p className="intervention_note_hint">
          Some lines are too close together to carry a number on the chart; the
          list gives their hours.
        </p>
      )}
    </>
  );
}
