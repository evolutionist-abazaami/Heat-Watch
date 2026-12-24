import proj4 from 'proj4';
import type { GridDef, Raster } from './types';
import { provider } from './provider';

const cache = new Map<string, Promise<Raster>>();
const MAX_CACHED = 24; // about 2 MB each

/** Fetch and decode the full-resolution image of a Cloud Optimized GeoTIFF. */
export function loadRaster(path: string, scale = 1, nodata = 255): Promise<Raster> {
  const hit = cache.get(path);
  if (hit) {
    cache.delete(path);
    cache.set(path, hit);
    return hit;
  }
  const job = (async () => {
    const { fromArrayBuffer } = await import('geotiff');
    const response = await fetch(provider.fileUrl(path));
    if (!response.ok) throw new Error(`Map layer ${path} returned HTTP ${response.status}`);
    const image = await (await fromArrayBuffer(await response.arrayBuffer())).getImage();
    const data = (await image.readRasters({ interleave: true })) as unknown as ArrayLike<number>;
    return { width: image.getWidth(), height: image.getHeight(), data, scale, nodata };
  })();
  cache.set(path, job);
  job.catch(() => cache.delete(path));
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return job;
}

export const valueAt = (r: Raster, i: number): number | null => (r.data[i] === r.nodata ? null : r.data[i] * r.scale);

const UTM30N = '+proj=utm +zone=30 +datum=WGS84 +units=m +no_defs';

/** Pixel index for a longitude/latitude, or null outside the analysis grid. */
export function pixelIndex(grid: GridDef, lon: number, lat: number): number | null {
  if (grid.crs !== 'EPSG:32630') throw new Error(`Unsupported grid projection ${grid.crs}`);
  const [x, y] = proj4('WGS84', UTM30N, [lon, lat]);
  const col = Math.floor((x - grid.origin[0]) / grid.resolution);
  const row = Math.floor((grid.origin[1] - y) / grid.resolution);
  return col >= 0 && row >= 0 && col < grid.width && row < grid.height ? row * grid.width + col : null;
}
