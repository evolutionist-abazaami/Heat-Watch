import type { Catalog, Hotspots, Period } from '../data/types';
import { dtemp, km2, num, pct, signed, temp } from './format';

const name = (p: Period) => `${p.season} season ${p.year}`;
const strength = (r: number) => (Math.abs(r) >= 0.7 ? 'strong' : Math.abs(r) >= 0.4 ? 'moderate' : Math.abs(r) >= 0.2 ? 'weak' : 'very weak');

/** Plain-language findings, each computed from the catalog. Nothing is said when the data are missing. */
export function observations(c: Catalog, hotspots: Hotspots, p: Period): string[] {
  const s = p.stats;
  if (!s) return [];
  const out: string[] = [];
  if (s.suhi) {
    const i = s.suhi.intensity;
    out.push(`In the ${name(p)}, urban surfaces averaged ${temp(s.suhi.urban)} and rural reference land ${temp(s.suhi.rural)}, a surface heat island intensity of ${dtemp(i)}.`);
  }
  const same = c.periods.filter((q) => q.season === p.season && q.status === 'ok' && q.stats);
  if (p.status === 'ok' && same.length >= 3) {
    const rank = [...same].sort((a, b) => b.stats!.lst.mean - a.stats!.lst.mean).findIndex((q) => q.id === p.id) + 1;
    const mean = same.reduce((t, q) => t + q.stats!.lst.mean, 0) / same.length;
    out.push(`Its municipal mean of ${temp(s.lst.mean)} ranks ${rank} of ${same.length} ${p.season} seasons with good coverage, ${dtemp(s.lst.mean - mean)} from their average.`);
  }
  if (s.lst_ndvi) {
    const r = s.lst_ndvi.pearson;
    out.push(`Surface temperature and vegetation show a ${strength(r)} ${r < 0 ? 'negative' : 'positive'} correlation (r = ${num(r, 2)}): greener cells tend to be ${r < 0 ? 'cooler' : 'warmer'}.`);
  }
  const a = c.land_cover[0];
  const b = c.land_cover.find((l) => l.year === p.year) ?? c.land_cover.at(-1);
  if (a && b && a.year !== b.year) {
    out.push(`Mapped built-up land was ${km2(a.classes.built.km2)} in ${a.year} and ${km2(b.classes.built.km2)} in ${b.year}. Classification error applies to both figures.`);
  }
  const t = c.trends[p.season].suhi;
  if (t) {
    const clear = t.ci_low > 0 || t.ci_high < 0;
    out.push(`Across ${t.n} ${p.season} seasons, heat island intensity changed by ${signed(t.slope_per_decade, 2)} °C per decade (95% interval ${signed(t.ci_low, 2)} to ${signed(t.ci_high, 2)}), ${clear ? 'which is distinguishable from no change' : 'which is not distinguishable from no change'}.`);
  }
  const hot = hotspots.features.filter((f) => f.properties.season === p.season);
  if (hot.length) {
    const top = hot[0].properties;
    out.push(`${hot.length} persistent ${p.season}-season hotspots are mapped. The largest covers ${num(top.area_ha, 0)} ha near ${top.near} and averages ${dtemp(top.anomaly)} relative to the municipality.`);
  }
  if (p.status === 'limited') out.push(`Coverage is limited to ${pct(p.coverage, 0)} of the municipality, so these figures are provisional.`);
  return out;
}
