export type Season = 'dry' | 'wet';
export type Status = 'ok' | 'limited' | 'unavailable';
export type Variable = 'lst' | 'ndvi' | 'ndbi';
export type ClassKey = 'built' | 'forest' | 'agriculture' | 'grass' | 'water' | 'bare';

export interface Summary { mean: number; sd: number; min: number; max: number; p2: number; median: number; p98: number }
export interface Relationship { n: number; pearson: number; spearman: number; slope: number; intercept: number; r2: number }
export interface Suhi { urban: number; rural: number; intensity: number; urban_coverage: number; rural_coverage: number }
export interface Scene { id: string; date: string; platform: string; scene_cloud: number; path: string; row: string; clear_fraction: number; used: boolean; rejected: string | null }

export interface PeriodStats {
  lst: Summary; ndvi: Summary; ndbi: Summary;
  vegetated_share: number;
  suhi: Suhi | null;
  lst_by_class: Partial<Record<ClassKey, { mean: number; n: number }>>;
  histogram: { from: number; share: number }[];
  lst_ndvi: Relationship | null;
  lst_ndbi: Relationship | null;
}

export interface Period {
  id: string; year: number; season: Season; window: [string, string]; status: Status; coverage: number;
  source: string; median_observations: number; scenes: Scene[];
  stats: PeriodStats | null;
  rasters: Record<Variable, string> | null;
  samples?: string;
}

export interface LandCover {
  year: number; raster: string; mapped_share: number;
  classes: Record<ClassKey, { km2: number; share: number }>;
}

export interface Trend { n: number; slope_per_decade: number; ci_low: number; ci_high: number; slope: number; intercept: number; p: number }

export interface Accuracy {
  reference: string; design: string; map_year: number; n: number; overall: number; kappa: number;
  classes: { key: ClassKey; users: number | null; producers: number | null; reference_n: number; training_n: number }[];
  confusion: number[][];
}

export interface GridDef {
  crs: string; resolution: number; width: number; height: number;
  origin: [number, number]; corners: [number, number][];
}

export interface Catalog {
  schema: number;
  /** "observed" = satellite-derived. "demonstration" puts a permanent banner on every page. */
  kind: 'observed' | 'demonstration';
  processed: string;
  area: { name: string; region: string; km2: number; bounds: [number, number, number, number] };
  grid: GridDef;
  layers: Record<Variable, { scale: number; nodata: number }>;
  seasons: Record<Season, { label: string; months: string }>;
  classes: { id: number; key: ClassKey; label: string; method: string; mapped: boolean }[];
  metadata: Record<'satellite' | 'archive' | 'cloud_mask' | 'composite' | 'resolution' | 'overpass', string>;
  reference_areas: { raster: string; urban_km2: number; rural_km2: number; urban_elevation: number; urban: string; rural: string };
  hotspot_method: { sd: number; persistence: number; min_periods: number; min_area_ha: number };
  thresholds: { coverage_ok: number; coverage_min: number; ndvi_vegetated: number; ndvi_decline: number };
  periods: Period[];
  persistence: Partial<Record<Season, { raster: string; periods: number }>>;
  land_cover: LandCover[];
  accuracy: Accuracy;
  trends: Record<Season, Record<'lst' | 'ndvi' | 'ndbi' | 'suhi', Trend | null>>;
  vectors: { boundary: string; places: string; hotspots: string };
}

export interface HotspotProps {
  id: string; season: Season; area_ha: number; anomaly: number; persistence: number; lon: number; lat: number;
  near: string; near_km: number; land_cover: ClassKey; land_cover_share: number;
}
export type Hotspots = GeoJSON.FeatureCollection<GeoJSON.Geometry, HotspotProps>;
export type Places = GeoJSON.FeatureCollection<GeoJSON.Point, { name: string; kind: string }>;

export interface Dataset { catalog: Catalog; boundary: GeoJSON.FeatureCollection; hotspots: Hotspots; places: Places }

export interface Raster { width: number; height: number; data: ArrayLike<number>; scale: number; nodata: number }
/** LST, NDVI, NDBI triples averaged over 90 m cells. */
export type Sample = [number, number, number];
