import type { Raster } from '../data/types';

const NODATA = -32768;

/** b - a on pixels observed in both rasters. */
export function difference(a: Raster, b: Raster): Raster {
  if (a.data.length !== b.data.length || a.scale !== b.scale) throw new Error('Rasters are not on the same grid');
  const out = new Int16Array(a.data.length).fill(NODATA);
  for (let i = 0; i < out.length; i++) {
    if (a.data[i] !== a.nodata && b.data[i] !== b.nodata) out[i] = b.data[i] - a.data[i];
  }
  return { width: a.width, height: a.height, data: out, scale: a.scale, nodata: NODATA };
}

export interface DiffStats { n: number; mean: number; p2: number; p98: number; meanA: number; meanB: number }

/** Paired statistics: both means use only the pixels the two periods share. */
export function pairedStats(a: Raster, b: Raster, diff: Raster): DiffStats | null {
  const values: number[] = [];
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < diff.data.length; i++) {
    if (diff.data[i] === diff.nodata) continue;
    values.push(diff.data[i]);
    sumA += a.data[i];
    sumB += b.data[i];
  }
  const n = values.length;
  if (!n) return null;
  const sorted = Int16Array.from(values).sort();
  const at = (q: number) => sorted[Math.min(n - 1, Math.floor(q * n))] * diff.scale;
  return { n, mean: ((sumB - sumA) / n) * a.scale, p2: at(0.02), p98: at(0.98), meanA: (sumA / n) * a.scale, meanB: (sumB / n) * a.scale };
}

/** Area in km² where the value is at or below a limit. */
export function areaAtOrBelow(r: Raster, limit: number, resolution: number): number {
  let n = 0;
  for (let i = 0; i < r.data.length; i++) if (r.data[i] !== r.nodata && r.data[i] * r.scale <= limit + 1e-9) n++;
  return (n * resolution ** 2) / 1e6;
}

export type Transition = 'built-gain' | 'veg-loss' | 'crop-change';
/** 1 = present in both years, 2 = gained, 3 = lost, 255 = neither or no data. */
export function transition(a: Raster, b: Raster, member: (cls: number) => boolean): Raster {
  const out = new Uint8Array(a.data.length).fill(255);
  for (let i = 0; i < out.length; i++) {
    const x = a.data[i];
    const y = b.data[i];
    if (x === a.nodata || y === b.nodata) continue;
    const was = member(x);
    const is = member(y);
    if (was && is) out[i] = 1;
    else if (is) out[i] = 2;
    else if (was) out[i] = 3;
  }
  return { width: a.width, height: a.height, data: out, scale: 1, nodata: 255 };
}

export function countKm2(r: Raster, value: number, resolution: number): number {
  let n = 0;
  for (let i = 0; i < r.data.length; i++) if (r.data[i] === value) n++;
  return (n * resolution ** 2) / 1e6;
}
