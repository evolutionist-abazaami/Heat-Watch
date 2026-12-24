import type { ClassKey, Raster, Season } from '../data/types';

type Rgb = [number, number, number];
export interface Ramp { stops: string[]; min: number; max: number; unit: string; digits: number; signed?: boolean }

/** Lightness falls monotonically along each sequential ramp. */
export const RAMPS = {
  lst: ['#fff6cf', '#fedc8a', '#fdb556', '#f58634', '#dd5325', '#b0281f', '#6f1220'],
  ndvi: ['#f5f1e1', '#dde6b8', '#b2d28c', '#7bb768', '#43954d', '#1b7038', '#084a26'],
  ndbi: ['#f4f1f6', '#dccfe3', '#c0a8cd', '#a180b3', '#805a96', '#5f3875', '#401b52'],
  persistence: ['#fdf1e6', '#fccfa6', '#f8a468', '#ea7434', '#c74c18', '#8a2f0d'],
  diverging: ['#1757ac', '#519ced', '#b6d5f8', '#efefef', '#f7bdb6', '#e2605a', '#a51f28'],
  vegChange: ['#8a4a0b', '#c98a3a', '#ecd3a4', '#efefef', '#b7dcc0', '#4fa06b', '#0f5f38'],
};

export const CLASS_COLORS: Record<ClassKey, string> = {
  built: '#c2255c', forest: '#00801f', agriculture: '#f0a000', grass: '#35c0a0', water: '#257de0', bare: '#a8562a',
};
export const SEASON_COLORS: Record<Season, string> = { dry: '#f47230', wet: '#257de0' };
export const AREA_COLORS = { urban: '#c2255c', rural: '#00a888' };
export const CHANGE_COLORS = { stable: '#8b95a0', gained: '#ec4647', lost: '#257de0' };

export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

export function rampColor(stops: string[], t: number): Rgb {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const a = hexToRgb(stops[i]);
  const b = hexToRgb(stops[i + 1]);
  return a.map((v, k) => Math.round(v + (b[k] - v) * (x - i))) as Rgb;
}

function paint(r: Raster, color: (value: number) => Rgb | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = r.width;
  canvas.height = r.height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(r.width, r.height);
  const px = image.data;
  for (let i = 0; i < r.data.length; i++) {
    if (r.data[i] === r.nodata) continue;
    const c = color(r.data[i]);
    if (!c) continue;
    px[i * 4] = c[0];
    px[i * 4 + 1] = c[1];
    px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function paintRamp(r: Raster, ramp: Ramp): HTMLCanvasElement {
  const lut = Array.from({ length: 256 }, (_, i) => rampColor(ramp.stops, i / 255));
  const span = ramp.max - ramp.min || 1;
  return paint(r, (v) => lut[Math.min(255, Math.max(0, Math.round(((v * r.scale - ramp.min) / span) * 255)))]);
}

export function paintClasses(r: Raster, colors: Record<number, string>): HTMLCanvasElement {
  const rgb = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, hexToRgb(v)]));
  return paint(r, (v) => rgb[v] ?? null);
}
