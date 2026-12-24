import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, LineChart, ReferenceLine, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import type { Catalog, ClassKey, Period, PeriodStats, Relationship, Sample, Season, Variable } from '../../data/types';
import { AREA_COLORS, CLASS_COLORS, SEASON_COLORS } from '../../lib/color';
import { num, pct, signed, ticks } from '../../lib/format';
import { periodName } from '../ui';
import { landCoverFor, years } from '../../state/dataset';
import { AXIS, ChartFrame, GRID, TIP } from './ChartFrame';

export const VARIABLE: Record<Variable, { short: string; name: string; unit: string; digits: number }> = {
  lst: { short: 'LST', name: 'Land surface temperature', unit: '°C', digits: 1 },
  ndvi: { short: 'NDVI', name: 'Vegetation index (NDVI)', unit: '', digits: 2 },
  ndbi: { short: 'NDBI', name: 'Built-up index (NDBI)', unit: '', digits: 2 },
};
const seasonLegend = [{ label: 'Dry season', color: SEASON_COLORS.dry }, { label: 'Wet season', color: SEASON_COLORS.wet }];

/** Filled dot = good coverage, hollow dot = limited coverage. */
function StatusDot({ cx, cy, stroke, payload, dataKey }: { cx?: number; cy?: number; stroke?: string; payload?: Record<string, unknown>; dataKey?: unknown }) {
  if (cx == null || cy == null) return null;
  const limited = payload?.[`${String(dataKey)}Status`] === 'limited';
  return <circle cx={cx} cy={cy} r={4.5} fill={limited ? '#fff' : stroke} stroke={limited ? stroke : '#fff'} strokeWidth={2} />;
}

export function SeasonSeries({ catalog, title, note, pick, digits, unit = '', height, className }: {
  catalog: Catalog; title: string; note?: string; pick: (s: PeriodStats) => number | null | undefined; digits: number; unit?: string; height?: number; className?: string;
}) {
  const at = (year: number, season: Season) => catalog.periods.find((p) => p.year === year && p.season === season);
  const rows = years(catalog).map((year) => {
    const [d, w] = (['dry', 'wet'] as const).map((s) => at(year, s));
    return { year, dry: d?.stats ? pick(d.stats) ?? null : null, wet: w?.stats ? pick(w.stats) ?? null : null, dryStatus: d?.status, wetStatus: w?.status };
  });
  const values = rows.flatMap((r) => [r.dry, r.wet]).filter((v) => v != null);
  const yt = ticks(Math.min(...values), Math.max(...values));
  return (
    <ChartFrame title={title} note={note ?? 'Hollow points have limited coverage. Gaps are periods without reliable data.'} height={height} className={className} legend={seasonLegend}
      table={{ columns: ['Year', `Dry season${unit && ` (${unit})`}`, 'Dry status', `Wet season${unit && ` (${unit})`}`, 'Wet status'], rows: rows.map((r) => [r.year, r.dry, r.dryStatus, r.wet, r.wetStatus]) }}>
      <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" {...AXIS} />
        <YAxis {...AXIS} width={52} domain={[yt[0], yt.at(-1)!]} ticks={yt} tickFormatter={(v: number) => num(v, digits)} />
        <Tooltip {...TIP} formatter={(v, n) => [`${num(Number(v), digits)}${unit && ` ${unit}`}`, n]} />
        {(['dry', 'wet'] as const).map((s) => (
          <Line key={s} dataKey={s} name={s === 'dry' ? 'Dry season' : 'Wet season'} stroke={SEASON_COLORS[s]} strokeWidth={2} dot={<StatusDot />} activeDot={{ r: 6 }} isAnimationActive={false} />
        ))}
      </LineChart>
    </ChartFrame>
  );
}

export function UrbanRuralSeries({ catalog, season }: { catalog: Catalog; season: Season }) {
  const rows = catalog.periods.filter((p) => p.season === season).map((p) => ({
    year: p.year, urban: p.stats?.suhi?.urban ?? null, rural: p.stats?.suhi?.rural ?? null, urbanStatus: p.status, ruralStatus: p.status, gap: p.stats?.suhi?.intensity ?? null,
  }));
  return (
    <ChartFrame title={`Urban and rural mean LST, ${season} season`} note="The gap between the lines is the surface urban heat island intensity."
      legend={[{ label: 'Urban reference', color: AREA_COLORS.urban }, { label: 'Rural reference', color: AREA_COLORS.rural }]}
      table={{ columns: ['Year', 'Urban (°C)', 'Rural (°C)', 'SUHI (°C)', 'Status'], rows: rows.map((r) => [r.year, r.urban, r.rural, r.gap, r.urbanStatus]) }}>
      <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" {...AXIS} />
        <YAxis {...AXIS} width={52} domain={['auto', 'auto']} tickFormatter={(v: number) => num(v, 0)} />
        <Tooltip {...TIP} formatter={(v, n) => [`${num(Number(v))} °C`, n]} />
        <Line dataKey="urban" name="Urban" stroke={AREA_COLORS.urban} strokeWidth={2} dot={<StatusDot />} isAnimationActive={false} />
        <Line dataKey="rural" name="Rural" stroke={AREA_COLORS.rural} strokeWidth={2} dot={<StatusDot />} isAnimationActive={false} />
      </LineChart>
    </ChartFrame>
  );
}

export function Relation({ period, samples, index, fit }: { period: Period; samples: Sample[]; index: 'ndvi' | 'ndbi'; fit: Relationship }) {
  const k = index === 'ndvi' ? 1 : 2;
  const points = samples.map((s) => ({ x: s[k], y: s[0] }));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const ends = [Math.min(...xs), Math.max(...xs)].map((x) => ({ x, fit: fit.intercept + fit.slope * x }));
  const xt = ticks(Math.min(...xs), Math.max(...xs));
  const yt = ticks(Math.min(...ys), Math.max(...ys));
  return (
    <ChartFrame title={`LST versus ${VARIABLE[index].short}, ${periodName(period).toLowerCase()}`} height={320}
      note={`Pearson r = ${num(fit.pearson, 2)}, Spearman ρ = ${num(fit.spearman, 2)}, R² = ${num(fit.r2, 2)} over ${fit.n.toLocaleString('en')} cells of 90 m. Plot shows a random ${samples.length}.`}
      table={{ columns: ['LST (°C)', VARIABLE[index].short], rows: samples.map((s) => [s[0], s[k]]) }}>
      <ComposedChart margin={{ top: 8, right: 16, bottom: 18, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis type="number" dataKey="x" {...AXIS} domain={[xt[0], xt.at(-1)!]} ticks={xt} tickFormatter={(v: number) => num(v, 1)}
          label={{ value: VARIABLE[index].name, position: 'insideBottom', offset: -12, fill: '#56616c', fontSize: 13 }} />
        <YAxis type="number" dataKey="y" {...AXIS} width={52} domain={[yt[0], yt.at(-1)!]} ticks={yt} tickFormatter={(v: number) => num(v, 0)}
          label={{ value: 'LST (°C)', angle: -90, position: 'insideLeft', offset: 8, fill: '#56616c', fontSize: 13 }} />
        <Tooltip {...TIP} cursor={false} labelFormatter={() => ''} formatter={(v, n) => [num(Number(v), n === 'x' ? 2 : 1), n === 'x' ? VARIABLE[index].short : 'LST (°C)']} />
        <Scatter data={points} fill={index === 'ndvi' ? '#008a17' : '#6a4ce2'} fillOpacity={0.45} isAnimationActive={false} shape={<Dot />} />
        <Line data={ends} dataKey="fit" stroke="#17202a" strokeWidth={2} dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />
      </ComposedChart>
    </ChartFrame>
  );
}
function Dot({ cx, cy, fill }: { cx?: number; cy?: number; fill?: string }) {
  return <g><circle cx={cx} cy={cy} r={10} fill="transparent" /><circle cx={cx} cy={cy} r={3.5} fill={fill} fillOpacity={0.45} /></g>;
}

export function ClassTemperature({ catalog, period }: { catalog: Catalog; period: Period }) {
  const rows = catalog.classes.flatMap((c) => {
    const v = period.stats?.lst_by_class[c.key];
    return v ? [{ key: c.key, label: c.label, mean: v.mean, delta: v.mean - period.stats!.lst.mean, km2: (v.n * catalog.grid.resolution ** 2) / 1e6 }] : [];
  }).sort((a, b) => b.delta - a.delta);
  const xt = ticks(Math.min(0, ...rows.map((r) => r.delta)) - 0.8, Math.max(0, ...rows.map((r) => r.delta)) + 0.4);
  return (
    <ChartFrame title={`Surface temperature by land cover, ${periodName(period).toLowerCase()}`} note={`Difference from the municipal mean of ${num(period.stats!.lst.mean)} °C`} height={rows.length * 46 + 34}
      table={{ columns: ['Land cover', 'Mean LST (°C)', 'Difference (°C)', 'Observed area (km²)'], rows: rows.map((r) => [r.label, num(r.mean), signed(r.delta), num(r.km2)]) }}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 44, bottom: 0, left: 0 }}>
        <XAxis type="number" {...AXIS} domain={[xt[0], xt.at(-1)!]} ticks={xt} tickFormatter={(v: number) => signed(v, 0)} />
        <YAxis type="category" dataKey="label" {...AXIS} width={165} />
        <Tooltip {...TIP} cursor={{ fill: '#f3f5f2' }} formatter={(v) => [`${signed(Number(v))} °C`, 'Difference']} />
        <ReferenceLine x={0} stroke="#56616c" />
        <Bar dataKey="delta" barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {rows.map((r) => <Cell key={r.key} fill={CLASS_COLORS[r.key]} />)}
          <LabelList dataKey="delta" position="right" formatter={(v) => signed(Number(v))} style={{ fill: '#17202a', fontSize: 13 }} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

export function Histogram({ period }: { period: Period }) {
  const rows = period.stats!.histogram;
  const yt = ticks(0, Math.max(...rows.map((r) => r.share)));
  return (
    <ChartFrame title={`Distribution of surface temperature, ${periodName(period).toLowerCase()}`} note="Share of observed area in each 0.5 °C step"
      table={{ columns: ['From (°C)', 'To (°C)', 'Share of area'], rows: rows.map((r) => [r.from, r.from + 0.5, pct(r.share)]) }}>
      <BarChart data={rows} barCategoryGap={1} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="from" {...AXIS} tickFormatter={(v: number) => num(v, 0)} minTickGap={18} />
        <YAxis {...AXIS} width={46} domain={[0, yt.at(-1)!]} ticks={yt} tickFormatter={(v: number) => pct(v, 0)} />
        <Tooltip {...TIP} cursor={{ fill: '#f3f5f2' }} labelFormatter={(v) => `${num(Number(v))} to ${num(Number(v) + 0.5)} °C`} formatter={(v) => [pct(Number(v)), 'Share of area']} />
        <Bar dataKey="share" fill="#dd5325" radius={[2, 2, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartFrame>
  );
}

export function LandCoverSeries({ catalog, keys, title, note }: { catalog: Catalog; keys: ClassKey[]; title: string; note?: string }) {
  const list = catalog.classes.filter((c) => keys.includes(c.key));
  const rows = catalog.land_cover.map((l) => ({ year: l.year, ...Object.fromEntries(list.map((c) => [c.key, l.classes[c.key].km2])) }) as Record<string, number>);
  return (
    <ChartFrame title={`${title} (km²)`} note={note} legend={list.map((c) => ({ label: c.label, color: CLASS_COLORS[c.key] }))}
      table={{ columns: ['Year', ...list.map((c) => `${c.label} (km²)`)], rows: rows.map((r) => [r.year, ...list.map((c) => r[c.key])]) }}>
      <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="year" {...AXIS} />
        <YAxis {...AXIS} width={52} domain={[0, 'auto']} />
        <Tooltip {...TIP} formatter={(v, n) => [`${num(Number(v))} km²`, n]} />
        {list.map((c) => <Line key={c.key} dataKey={c.key} name={c.label} stroke={CLASS_COLORS[c.key]} strokeWidth={2} dot={{ r: 4, fill: CLASS_COLORS[c.key], stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />)}
      </LineChart>
    </ChartFrame>
  );
}

export const builtShare = (c: Catalog, year: number) => landCoverFor(c, year)?.classes.built.share ?? null;
