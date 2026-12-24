import { readFileSync, existsSync } from 'node:fs';
import { fromArrayBuffer } from 'geotiff';
import { describe, expect, it } from 'vitest';
import { pixelIndex } from '../src/data/raster';
import type { Catalog, Hotspots } from '../src/data/types';
import { observations } from '../src/lib/observations';

const read = (p: string) => readFileSync(`public/data/${p}`);
const catalog = JSON.parse(read('catalog.json').toString()) as Catalog;
const hotspots = JSON.parse(read('hotspots.geojson').toString()) as Hotspots;
async function pixels(path: string) {
  const b = read(path);
  const image = await (await fromArrayBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)).getImage();
  return { image, data: (await image.readRasters({ interleave: true })) as unknown as Int16Array };
}

describe('published dataset', () => {
  it('is observed data and covers both seasons of every year', () => {
    expect(catalog.kind).toBe('observed');
    expect(catalog.periods).toHaveLength(26);
  });
  it('has files for everything it lists, and no statistics for unavailable periods', () => {
    for (const p of catalog.periods) {
      expect(p.stats === null).toBe(p.status === 'unavailable');
      expect(p.rasters === null).toBe(p.status === 'unavailable');
      for (const f of [...Object.values(p.rasters ?? {}), ...(p.samples ? [p.samples] : [])]) expect(existsSync(`public/data/${f}`)).toBe(true);
    }
  });
  it('states statistics that match the rasters', async () => {
    for (const p of catalog.periods.filter((x) => x.stats).slice(-4)) {
      for (const v of ['lst', 'ndvi', 'ndbi'] as const) {
        const { data } = await pixels(p.rasters![v]);
        const { scale, nodata } = catalog.layers[v];
        let n = 0;
        let sum = 0;
        for (const x of data) if (x !== nodata) { n++; sum += x; }
        const mean = (sum / n) * scale;
        expect(Math.abs(mean - p.stats![v].mean)).toBeLessThan(scale);
        if (v === 'lst') expect((n * 0.0009) / catalog.area.km2).toBeCloseTo(p.coverage, 2);
      }
    }
  });
  it('locates pixels the way the GeoTIFF does', async () => {
    const { image } = await pixels(catalog.reference_areas.raster);
    expect([image.getWidth(), image.getHeight()]).toEqual([catalog.grid.width, catalog.grid.height]);
    expect(image.getOrigin().slice(0, 2)).toEqual(catalog.grid.origin);
    const [nw, , se] = catalog.grid.corners;
    expect(pixelIndex(catalog.grid, nw[0] + 1e-4, nw[1] - 1e-4)).toBe(0);
    expect(pixelIndex(catalog.grid, se[0] - 1e-4, se[1] + 1e-4)).toBe(catalog.grid.width * catalog.grid.height - 1);
    expect(pixelIndex(catalog.grid, 0, 0)).toBeNull();
  });
  it('places each hotspot on a pixel that meets the persistence rule', async () => {
    for (const season of ['dry', 'wet'] as const) {
      const layer = catalog.persistence[season];
      if (!layer) continue;
      const { data } = await pixels(layer.raster);
      for (const f of hotspots.features.filter((x) => x.properties.season === season)) {
        const v = data[pixelIndex(catalog.grid, f.properties.lon, f.properties.lat)!];
        expect(v).toBeGreaterThanOrEqual(Math.floor(catalog.hotspot_method.persistence * 100));
      }
    }
  });
  it('writes observations only from available statistics', () => {
    for (const p of catalog.periods) {
      const text = observations(catalog, hotspots, p);
      expect(text.length > 0).toBe(p.stats !== null);
      expect(text.join(' ')).not.toMatch(/Unavailable|NaN|undefined|null/);
    }
  });
});
