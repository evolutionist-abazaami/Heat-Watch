import type { Catalog, Hotspots } from '../data/types';
import type { Table } from './export';

export const correlationTable = (c: Catalog): Table => ({
  columns: ['Year', 'Season', 'Status', 'Cells', 'NDVI Pearson r', 'NDVI Spearman ρ', 'NDVI slope (°C per unit)', 'NDBI Pearson r', 'NDBI Spearman ρ', 'NDBI slope (°C per unit)'],
  rows: c.periods.map((p) => {
    const [v, b] = [p.stats?.lst_ndvi, p.stats?.lst_ndbi];
    return [p.year, p.season, p.status, v?.n, v?.pearson, v?.spearman, v?.slope, b?.pearson, b?.spearman, b?.slope];
  }),
});

export const statisticsTable = (c: Catalog): Table => ({
  columns: ['data_kind', 'year', 'season', 'window_start', 'window_end', 'status', 'coverage', 'usable_scenes', 'scene_dates', 'lst_mean_c', 'lst_sd_c', 'lst_min_c', 'lst_p2_c', 'lst_median_c', 'lst_p98_c', 'lst_max_c',
    'ndvi_mean', 'ndbi_mean', 'vegetated_share', 'urban_lst_c', 'rural_lst_c', 'suhi_c'],
  rows: c.periods.map((p) => {
    const s = p.stats;
    const used = p.scenes.filter((x) => x.used);
    return [c.kind, p.year, p.season, ...p.window, p.status, p.coverage, used.length, used.map((x) => x.date).join(' '), s?.lst.mean, s?.lst.sd, s?.lst.min, s?.lst.p2, s?.lst.median, s?.lst.p98, s?.lst.max,
      s?.ndvi.mean, s?.ndbi.mean, s?.vegetated_share, s?.suhi?.urban, s?.suhi?.rural, s?.suhi?.intensity];
  }),
});

export const landCoverTable = (c: Catalog): Table => ({
  columns: ['data_kind', 'year', 'class', 'mapped', 'area_km2', 'share'],
  rows: c.land_cover.flatMap((l) => c.classes.map((k) => [c.kind, l.year, k.label, k.mapped ? 'yes' : 'no', k.mapped ? l.classes[k.key].km2 : null, k.mapped ? l.classes[k.key].share : null])),
});

export const hotspotTable = (c: Catalog, h: Hotspots): Table => ({
  columns: ['data_kind', 'id', 'season', 'nearest_place', 'distance_km', 'latitude', 'longitude', 'area_ha', 'mean_lst_anomaly_c', 'share_of_seasons_hot', 'main_land_cover', 'main_land_cover_share'],
  rows: h.features.map(({ properties: p }) => [c.kind, p.id, p.season, p.near, p.near_km, p.lat, p.lon, p.area_ha, p.anomaly, p.persistence, p.land_cover, p.land_cover_share]),
});
