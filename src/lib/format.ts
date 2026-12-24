export const DASH = 'Unavailable';
const fix = (v: number, d: number) => (Math.abs(v) < 0.5 / 10 ** d ? 0 : v).toFixed(d).replace('-', '−');
export const num = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? DASH : fix(v, d));
export const signed = (v: number | null | undefined, d = 1) => {
  const s = num(v, d);
  return s !== DASH && v! > 0 && Number(v!.toFixed(d)) !== 0 ? `+${s}` : s;
};
const unit = (s: string, u: string) => (s === DASH ? s : s + u);
export const temp = (v: number | null | undefined, d = 1) => unit(num(v, d), '\u00a0°C');
export const dtemp = (v: number | null | undefined, d = 1) => unit(signed(v, d), '\u00a0°C');
export const pct = (v: number | null | undefined, d = 1) => unit(num(v == null ? v : v * 100, d), '%');
export const km2 = (v: number | null | undefined, d = 1) => unit(num(v, d), '\u00a0km²');
/** Evenly spaced round ticks that cover [min, max]. */
export function ticks(min: number, max: number, target = 5): number[] {
  const raw = (max - min || 1) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find((m) => m * mag >= raw * 0.999)! * mag;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(6)));
}
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
