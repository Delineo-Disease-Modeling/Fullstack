import type { GeoJSONData } from '@/lib/cz-geo';

export type TraceCandidate = {
  cbg?: string;
  score?: number;
  rank?: number;
  selected?: boolean;
  movement_to_cluster?: number;
  movement_to_full_cluster?: number;
  movement_to_outside?: number;
  movement_contributes_after_selection?: boolean;
  seed_distance_km?: number;
  seed_movement_loss?: number;
  seed_capture_after?: number;
  czi_after?: number;
  [key: string]: unknown;
};

export type TraceClusterDelta = {
  added?: string[];
  removed?: string[];
};

export type TraceStep = {
  cluster_before?: string[];
  cluster_after?: string[];
  cluster_before_delta?: TraceClusterDelta;
  cluster_after_delta?: TraceClusterDelta;
  selected_cbg?: string;
  candidates?: TraceCandidate[];
};

export type TracePayload = {
  algorithm?: string;
  algorithm_metadata?: ClusterAlgorithmMetadata | null;
  supports_stepwise?: boolean;
  step_encoding?: string;
  steps?: TraceStep[];
  note?: string;
  // Set on a deferred preview trace: steps are fetched on demand from
  // /clustering-trace/<clustering_id>.
  deferred?: boolean;
  step_count?: number;
  clustering_id?: number | string;
  // Set by the UI when fetching a deferred trace fails.
  load_error?: string;
};

export type ClusteringTraceResponse = {
  trace?: TracePayload | null;
  trace_geojson?: GeoJSONData | null;
};

export type TraceLayerData = {
  clusterSet: Set<string>;
  candidateByCbg: Map<string, TraceCandidate>;
  selectedCbg?: string;
  minScore: number;
  maxScore: number;
};

export type PoiAnalysis = {
  placekey?: string;
  location_name?: string;
  rank?: number;
  cluster_flow?: number;
  flow_share?: number;
};

export type ZoneMetrics = {
  movement_inside?: number;
  movement_boundary?: number;
  czi?: number;
  cbg_count?: number;
};

export type ResolvedSeedLookup = {
  query: string;
  cbg: string;
  cityName: string;
  seedName: string;
  seedCbgs: string[];
  seedZip?: string;
};

export type LookupLocationResult = {
  cbg: string;
  city: string;
  state: string;
  zip?: string;
  seed_type: 'zip' | 'cbg';
  seed_name: string;
  seed_cbgs: string[];
};

export type HierarchicalSatellite = {
  unit_id?: string;
  label?: string;
  population?: number;
  coupling?: number;
  shared_flow?: number;
  cbg_count?: number;
};

export type HierarchicalAlgorithmMetadata = {
  seed_cbgs?: string[];
  seed_zip_codes?: string[];
  core_cluster?: string[];
  core_population?: number;
  core_containment?: {
    origin?: number;
    destination?: number;
    zone?: number;
  };
  final_containment?: {
    origin?: number;
    destination?: number;
    zone?: number;
  };
  selected_satellites?: HierarchicalSatellite[];
  external_pressure_share?: number;
  population_target_met?: boolean;
};

export type MobilityPruneAlgorithmMetadata = {
  seed_cbgs?: string[];
  missing_seed_cbgs?: string[];
  seed_population?: number;
  bounded_envelope?: boolean;
  envelope_population_target?: number;
  envelope_population_multiplier?: number;
  envelope_population_floor?: number;
  envelope_max_cbgs?: number;
  min_seed_capture?: number;
  envelope_growth_iterations?: number;
  envelope_limited_by_cbg_cap?: boolean;
  stopped_by_seed_capture_floor?: boolean;
  initial_cbg_count?: number;
  initial_population?: number;
  initial_movement_inside?: number;
  initial_movement_boundary?: number;
  initial_czi?: number;
  seed_movement_total?: number;
  initial_seed_movement_captured?: number;
  initial_seed_capture_share?: number;
  final_seed_movement_captured?: number;
  final_seed_capture_share?: number;
  final_movement_inside?: number;
  final_movement_boundary?: number;
  final_czi?: number;
  population_target_met?: boolean;
  population_reduced?: number;
  removed_cbg_count?: number;
};

export type ClusterAlgorithmMetadata = HierarchicalAlgorithmMetadata &
  MobilityPruneAlgorithmMetadata;

export type GuidedLinkedCbgDetail = {
  cbg?: string;
  population?: number;
  seed_outbound_flow?: number;
  seed_inbound_flow?: number;
  seed_bidirectional_flow?: number;
  distance_km?: number;
  gateway_score?: number;
};

export type GuidedDestinationCandidate = {
  unit_id: string;
  label: string;
  unit_type?: string;
  cbgs: string[];
  gateway_cbgs?: GuidedLinkedCbgDetail[];
  cbg_count?: number;
  city_cbg_count?: number;
  zip_codes?: string[];
  zip_count?: number;
  population?: number;
  city_population?: number;
  outbound_flow?: number;
  inbound_flow?: number;
  bidirectional_flow?: number;
  coupling?: number;
  share_of_seed_external_bidirectional?: number;
  share_of_seed_total_movement?: number;
  share_of_seed_external_outbound?: number;
  cumulative_external_bidirectional_share?: number;
  cumulative_external_outbound_share?: number;
  cumulative_seed_total_movement_share?: number;
  captured_bidirectional_flow?: number;
  captured_bidirectional_flow_share?: number;
  distance_km?: number;
  recommended?: boolean;
};

export type GuidedSecondOrderMetadata = {
  seed_cbg: string;
  seed_cbgs: string[];
  seed_zip_codes?: string[];
  seed_city_labels?: string[];
  missing_seed_cbgs?: string[];
  seed_population?: number;
  total_seed_movement?: number;
  total_seed_internal_movement?: number;
  total_seed_external_outbound_flow?: number;
  total_seed_external_inbound_flow?: number;
  total_seed_external_bidirectional_flow?: number;
  unit_type?: string;
  approximation_note?: string;
  destination_count?: number;
  destinations: GuidedDestinationCandidate[];
  recommended_unit_ids?: string[];
  recommended_captured_external_bidirectional_share?: number;
  recommended_captured_external_outbound_share?: number;
  recommended_captured_seed_total_movement_share?: number;
  recommended_explicit_population?: number;
  recommended_explicit_population_cap?: number;
};

export type GuidedSelectionSummary = {
  selectedLinkedOutboundFlow: number;
  selectedLinkedOutboundShare: number;
  selectedExternalBidirectionalShare: number;
  selectedSeedMovementShare: number;
  externalRemainderShare: number;
  selectedPopulation: number;
};

export type GuidedSelectionStyle = {
  fillColor: string;
  lineColor: string;
};

export type SeedEditAction = 'observe' | 'add' | 'remove';

export type ClusteringPreviewResponse = {
  cluster?: string[];
  clustering_id?: number | string;
  seed_cbg?: string;
  center?: [number, number] | null;
  size?: number | string;
  use_test_data?: boolean;
  algorithm_metadata?: ClusterAlgorithmMetadata | null;
  trace?: TracePayload | null;
  algorithm?: string;
  clustering_params?: {
    seed_guard_distance_km?: number | string;
    min_seed_capture?: number | string;
  } | null;
  geojson?: GeoJSONData | null;
  trace_geojson?: GeoJSONData | null;
};

export type V2RegionMetadata = {
  method: 'v2';
  zip_code: string;
  core_cbgs: string[];
  added_cbgs: string[];
  coverage: {
    target: number;
    inbound_achieved: number | null;
    outbound_achieved: number | null;
    inbound_external_jobs: number;
    outbound_external_jobs: number;
  };
  sources: {
    geography_vintage: number;
    tiger_release: number;
    lodes_release: string;
    lodes_year: number;
    job_type: string;
    population_year: number;
    coverage_complete: boolean;
    workplace_states: string[];
    requested_workplace_states: string[];
    unavailable_workplace_states?: string[];
    coverage_scope: string;
  };
};

export type V2RegionPreview = {
  population_by_cbg: Record<string, number>;
  cluster: string[];
  size: number;
  center: [number, number];
  geojson: GeoJSONData;
  algorithm: 'lodes_commuting';
  region_metadata: V2RegionMetadata;
};

export type V2CensusPreparation = {
  stage: 'census_inputs';
  preview_id: number;
  seed: number;
  cluster: string[];
  summary: {
    cbg_count: number;
    county_count: number;
    population: number;
    household_count: number | null;
    household_population: number | null;
    group_quarters_population: number | null;
  };
  census: {
    missing_fields: {
      cbg?: string;
      county?: string;
      field: string;
      census_variable: string | null;
      reason: 'not_available' | 'suppressed';
    }[];
    block_groups: Record<string, {
      population: number;
      county_geoid: string;
      sex_age: { sex: string; min_age: number; max_age: number; count: number }[];
      households: Record<string, number | null>;
      residence: { household_population: number | null; group_quarters_population: number | null };
      employment: Record<string, number | null>;
      enrollment: Record<string, number | null>;
      commuting: { workers: number | null; worked_from_home: number | null };
    }>;
    distributions_by_county: Record<string, {
      employment_by_sex_age: Record<string, number | null>;
      enrollment_by_sex_age: Record<string, number | null>;
    }>;
    sources: { dataset: string; year: number; tables: string[]; county_distribution_tables: string[] };
  };
};

export type V2MapDownload = {
  total_tiles: number;
  successful_tiles: number;
  failed_tiles: { tile: [number, number]; reason: string; message: string; affected_cbgs: string[] }[];
};
export type V2MapDownloads = { places: V2MapDownload; homes: V2MapDownload };

export type V2MapPreparation = {
  complete: boolean;
  downloads: V2MapDownloads;
  stage: 'places';
  preview_id: number;
  cluster: string[];
  missing_fields: { field: string; reason: string }[];
  summary: {
    place_count: number;
    places_by_function: Record<string, number>;
    cbgs_without_places: number;
    osm_home_points: number;
    cbgs_without_osm_homes: number;
  };
};

export type V2TownGeneration = {
  map_complete: boolean;
  map_downloads: V2MapDownloads;
  allow_incomplete_map: boolean;
  stage: 'town';
  hours: number;
  seed: number;
  summary: {
    people_count: number;
    home_count: number;
    population: {
      homes_from_osm: number;
      homes_sampled: number;
      census_population: number;
      census_households: number | null;
      generated_households: number;
      constrained_block_groups: number;
      unconstrained_block_groups: number;
      size_adjustment_people: number;
    };
    places: number;
    anchors: {
      students_with_school: number;
      students_without_school: number;
      households_with_worship: number;
    };
    commute: { workers: number; poi: number; unmatched_no_osm: number; out_of_zone: number; no_flows: number };
  };
};
