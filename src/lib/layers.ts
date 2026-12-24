import type { Catalog, Raster, Variable } from '../data/types';
import { VARIABLE } from '../components/charts/charts';
import { AREA_COLORS, CHANGE_COLORS, CLASS_COLORS, RAMPS, type Ramp } from './color';

export type LayerId = Variable | 'lulc' | 'persistence' | 'reference';

const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.round(q * (values.length - 1))];

/**
 * One scale for all published periods, so colours mean the same thing in every year and season.
 * The limits are quartiles of the well-covered periods' 2nd and 98th percentiles, so one unusual season
 * cannot flatten the rest. Values beyond a limit take the end colour, which the legend marks with ≤ and ≥.
 */
export function sharedRamp(c: Catalog, v: Variable, only?: string[]): Ramp {
  const stats = c.periods.filter((p) => p.stats && (only ? only.includes(p.id) : p.status === 'ok')).map((p) => p.stats![v]);
  const step = v === 'lst' ? 1 : 0.05;
  const min = Math.floor(quantile(stats.map((s) => s.p2), 0.25) / step) * step;
  const max = Math.ceil(quantile(stats.map((s) => s.p98), 0.75) / step) * step;
  return { stops: RAMPS[v], min, max, unit: VARIABLE[v].unit, digits: VARIABLE[v].digits };
}

/** Symmetric around zero, so grey always means no change. */
export function diffRamp(v: Variable, p2: number, p98: number): Ramp {
  const step = v === 'lst' ? 1 : 0.05;
  const m = Math.max(step, Math.ceil(Math.max(Math.abs(p2), Math.abs(p98)) / step) * step);
  return { stops: v === 'ndvi' ? RAMPS.vegChange : RAMPS.diverging, min: -m, max: m, unit: VARIABLE[v].unit, digits: VARIABLE[v].digits, signed: true };
}

export const PERSISTENCE_RAMP: Ramp = { stops: RAMPS.persistence, min: 0, max: 100, unit: '% of seasons', digits: 0 };
export const classColors = (c: Catalog) => Object.fromEntries(c.classes.map((k) => [k.id, CLASS_COLORS[k.key]])) as Record<number, string>;
export const classItems = (c: Catalog) => c.classes.filter((k) => k.mapped).map((k) => ({ color: CLASS_COLORS[k.key], label: k.label }));
export const REFERENCE_COLORS = { 1: AREA_COLORS.urban, 2: AREA_COLORS.rural };
export const REFERENCE_ITEMS = [{ color: AREA_COLORS.urban, label: 'Urban reference' }, { color: AREA_COLORS.rural, label: 'Rural reference' }];
export const TRANSITION_COLORS = { 1: CHANGE_COLORS.stable, 2: CHANGE_COLORS.gained, 3: CHANGE_COLORS.lost };
export type { Raster };
