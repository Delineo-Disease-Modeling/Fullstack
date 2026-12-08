import dynamic from 'next/dynamic';
import type { V2TownGeneration } from '../types';

const V2ActivityView = dynamic(() => import('./v2-activity'), { ssr: false });

const count = (value: number) => value.toLocaleString();
const share = (value: number, total: number) =>
  total > 0 ? `${((value / total) * 100).toFixed(1)}%` : 'Not applicable';

export function V2GenerationSummary({ data, jobId }: { data: V2TownGeneration; jobId: number | null }) {
  const { population, commute, anchors } = data.summary;
  const students =
    anchors.students_with_school + anchors.students_without_school;
  const workersWithoutAnchor =
    commute.out_of_zone + commute.unmatched_no_osm + commute.no_flows;
  const rows = [
    {
      label: 'Home placement',
      assigned: population.homes_from_osm,
      total: data.summary.home_count,
      description: 'At mapped residential points',
      remaining: `${count(population.homes_sampled)} sampled inside their block group`
    },
    {
      label: 'Workplace assignment',
      assigned: commute.poi,
      total: commute.workers,
      description: 'With a mapped workplace',
      remaining: `${count(workersWithoutAnchor)} without a workplace anchor`
    },
    {
      label: 'School assignment',
      assigned: anchors.students_with_school,
      total: students,
      description: 'With a school anchor',
      remaining: `${count(anchors.students_without_school)} without a school anchor`
    }
  ];

  return (
    <section
      className="czgen_panel v2-region-summary"
      aria-labelledby="v2-quality-heading"
    >
      <div className="v2-region-section-header">
        <h3 id="v2-quality-heading" className="v2-region-heading">
          Agent movement summary
        </h3>
        <span className="v2-input-status">Schedule complete</span>
      </div>
      <p>
        Review population and location assignments before handing this zone to
        simulation.
      </p>
      <dl className="v2-quality-metrics">
        {[
          ['People', data.summary.people_count],
          ['Residences', data.summary.home_count],
          ['Mapped places', data.summary.places],
          ['Schedule hours', data.hours]
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{typeof value === 'number' ? count(value) : value}</dd>
          </div>
        ))}
      </dl>
      <h4 className="v2-region-heading">Assignment coverage</h4>
      <div className="v2-quality-table-scroll">
        <table className="v2-population-table v2-quality-table">
          <thead>
            <tr>
              <th scope="col">Assignment</th>
              <th scope="col">Assigned / total</th>
              <th scope="col">Share</th>
              <th scope="col">Fallback or gap</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row">
                  <strong>{row.label}</strong>
                  <br />
                  {row.description}
                </th>
                <td>
                  {count(row.assigned)} / {count(row.total)}
                </td>
                <td>{share(row.assigned, row.total)}</td>
                <td>{row.remaining}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {jobId && <V2ActivityView jobId={jobId} />}
    </section>
  );
}
