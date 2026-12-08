import type { V2MapDownloads, V2MapPreparation } from '../types';

export function V2MapSummary({ data }: { data: V2MapPreparation }) {
  const summary = data.summary;
  const categories = [
    ['school', 'Schools'],
    ['grocery', 'Groceries'],
    ['pharmacy', 'Pharmacies'],
    ['clinic', 'Clinics and hospitals'],
    ['workplace', 'Other workplaces']
  ];
  const rows: [string, number][] = [
    [
      data.complete
        ? 'Total mapped places'
        : 'Available mapped places (partial)',
      summary.place_count
    ],
    ...categories.map(([key, label]): [string, number] => [
      label,
      summary.places_by_function[key] || 0
    ]),
    ['Residential building points', summary.osm_home_points]
  ];
  return (
    <details className="v2-input-details">
      <summary>
        <h3 id="v2-map-heading" className="v2-region-heading">
          Map inputs
        </h3>
        {!data.complete && (
          <span className="v2-input-status">Incomplete coverage</span>
        )}
      </summary>
      <div className="v2-region-summary">
        {!data.complete && (
          <p className="text-amber-800">
            Map preparation incomplete. Counts below include only retrieved
            data.
          </p>
        )}
        <V2MapDownloadsSummary downloads={data.downloads} />
        <p>
          OpenStreetMap locations within {data.cluster.length} confirmed block
          groups
        </p>
        <table className="v2-population-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, count]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Block groups with mapped places:{' '}
          {data.cluster.length - summary.cbgs_without_places} /{' '}
          {data.cluster.length}
          <br />
          Block groups with residential points:{' '}
          {data.cluster.length - summary.cbgs_without_osm_homes} /{' '}
          {data.cluster.length}
        </p>
        {(summary.cbgs_without_places > 0 ||
          summary.cbgs_without_osm_homes > 0 ||
          data.missing_fields.length > 0) && (
          <p className="text-amber-800">
            Some map coverage is missing. Homes without available residential
            points will use sampled locations inside their block group. Workers
            without a mapped employer may remain unmatched.
            {data.missing_fields.length > 0 &&
              `${data.downloads.places.failed_tiles.length ? ' No locations found in retrieved data; coverage is unknown in failed areas for: ' : ' No matching locations returned for: '}${data.missing_fields.map((item) => item.field.replace('places.', '')).join(', ')}.`}
          </p>
        )}
        <details>
          <summary>Data source and details</summary>
          <p>
            OpenStreetMap via Overpass, reusing cached tiles when available.
            Counts describe returned map features, not a complete inventory.
            Residential points are building locations, not dwelling-unit counts.
            Schools, groceries and healthcare locations are also eligible
            employers.
          </p>
        </details>
      </div>
    </details>
  );
}

export function V2MapDownloadsSummary({
  downloads
}: {
  downloads: V2MapDownloads;
}) {
  const datasets = [
    { key: 'places', label: 'Places', report: downloads.places },
    { key: 'homes', label: 'Residential points', report: downloads.homes }
  ];
  const noneRetrieved = datasets.every(
    ({ report }) => report.successful_tiles === 0
  );
  return (
    <>
      {noneRetrieved && (
        <p className="text-amber-800">No map tiles retrieved.</p>
      )}
      <table className="v2-population-table">
        <caption>Map download coverage</caption>
        <thead>
          <tr>
            <th scope="col">Dataset</th>
            <th scope="col">Successfully retrieved</th>
            <th scope="col">Not downloaded</th>
          </tr>
        </thead>
        <tbody>
          {datasets.map(({ key, label, report }) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td>
                {report.successful_tiles} / {report.total_tiles}
              </td>
              <td>{report.failed_tiles.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">
        Successful retrieval includes cached tiles and responses with no
        matching locations. Failed tiles have unknown coverage.
      </p>
      {datasets
        .filter(({ report }) => report.failed_tiles.length > 0)
        .map(({ key, label, report }) => (
          <details key={key}>
            <summary>
              {label}: failed tiles and potentially affected block groups
            </summary>
            {report.failed_tiles.map((failure) => (
              <div key={failure.tile.join(',')}>
                <p>
                  Tile {failure.tile.join(', ')}: {failure.reason}. Potentially
                  affected CBGs: {failure.affected_cbgs.join(', ')}.
                </p>
                <details>
                  <summary>Error details</summary>
                  <p>{failure.message}</p>
                </details>
              </div>
            ))}
          </details>
        ))}
    </>
  );
}
