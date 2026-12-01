import '@/styles/weekend-note.css';

// The colour of the weekend bands on an outcome chart. The chart and the key
// below it both use it, so they cannot drift apart.
export const WEEKEND_FILL = 'rgba(47, 53, 64, 0.08)';

// The key to the shaded bands on an outcome chart.
export default function WeekendNote() {
  return (
    <p className="weekend_note">
      <span
        className="weekend_note_swatch"
        style={{ backgroundColor: WEEKEND_FILL }}
        aria-hidden="true"
      />
      Shaded bands are weekends (Saturday and Sunday).
    </p>
  );
}
