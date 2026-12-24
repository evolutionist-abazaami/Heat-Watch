import { afterEach, describe, expect, it, vi } from 'vitest';
import { areaAtOrBelow, countKm2, difference, pairedStats, transition } from '../src/lib/analysis';
import { rampColor, RAMPS } from '../src/lib/color';
import { toCsv } from '../src/lib/export';
import { dtemp, num, pct, signed, temp, ticks } from '../src/lib/format';
import { BundledProvider, createProvider, SupabaseProvider } from '../src/data/provider';
import type { Raster } from '../src/data/types';

const N = -32768;
const raster = (data: number[], scale = 0.05): Raster => ({ width: data.length, height: 1, data: Int16Array.from(data), scale, nodata: N });

describe('raster comparison', () => {
  const a = raster([600, 610, N, 620]);
  const b = raster([620, 600, 640, N]);
  const d = difference(a, b);
  it('subtracts only where both periods were observed', () => expect([...(d.data as Int16Array)]).toEqual([20, -10, N, N]));
  it('uses shared pixels for both means', () => {
    const s = pairedStats(a, b, d)!;
    expect(s.n).toBe(2);
    expect(s.meanA).toBeCloseTo(30.25);
    expect(s.meanB).toBeCloseTo(30.5);
    expect(s.mean).toBeCloseTo(0.25);
  });
  it('returns nothing when no pixel is shared', () => {
    const [x, y] = [raster([1, N]), raster([N, 1])];
    expect(pairedStats(x, y, difference(x, y))).toBeNull();
  });
  it('includes the exact decline limit', () => expect(areaAtOrBelow(raster([-20, -19, N], 0.005), -0.1, 1000)).toBe(1));
  it('refuses rasters from different grids', () => expect(() => difference(a, raster([1]))).toThrow());
});

describe('land cover transitions', () => {
  const cls = (d: number[]): Raster => ({ width: d.length, height: 1, data: Uint8Array.from(d), scale: 1, nodata: 255 });
  const t = transition(cls([1, 1, 2, 2, 255]), cls([1, 2, 1, 4, 1]), (c) => c === 1);
  it('separates stable, gained and lost', () => expect([...(t.data as Uint8Array)]).toEqual([1, 3, 2, 255, 255]));
  it('measures area', () => expect(countKm2(t, 2, 1000)).toBe(1));
});

describe('formatting', () => {
  it('never shows a number for missing data', () => {
    for (const f of [num, signed, temp, dtemp, pct]) for (const v of [null, undefined, NaN]) expect(f(v)).toBe('Unavailable');
  });
  it('signs changes and avoids negative zero', () => {
    expect([signed(1.24), signed(-1.24), signed(0.01), signed(-0.01), dtemp(2)]).toEqual(['+1.2', '−1.2', '0.0', '0.0', '+2.0\u00a0°C']);
  });
  it('escapes CSV cells', () => expect(toCsv({ columns: ['a', 'b'], rows: [['x, "y"', null]] })).toBe('a,b\r\n"x, ""y""",\r\n'));
});

it('axis ticks are even, round and cover the data', () => {
  expect(ticks(0.13, 0.79)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  expect(ticks(-2.1, 6.2)).toEqual([-4, -2, 0, 2, 4, 6, 8]);
});

describe('colour ramps', () => {
  const light = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  it.each(['lst', 'ndvi', 'ndbi', 'persistence'] as const)('%s darkens steadily', (k) => {
    const l = Array.from({ length: 30 }, (_, i) => light(rampColor(RAMPS[k], i / 29)));
    l.slice(1).forEach((v, i) => expect(v).toBeLessThan(l[i]));
  });
});

describe('data provider', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('uses Supabase only when fully configured', () => {
    expect(createProvider({})).toBeInstanceOf(BundledProvider);
    expect(createProvider({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBeInstanceOf(BundledProvider);
    expect(createProvider({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' })).toBeInstanceOf(SupabaseProvider);
  });
  it('reports a missing dataset instead of inventing one', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    await expect(new BundledProvider().loadDataset()).rejects.toThrow('not found');
    vi.stubGlobal('fetch', async () => Response.json({}));
    await expect(new BundledProvider().loadDataset()).rejects.toThrow('No processed dataset');
  });
});
