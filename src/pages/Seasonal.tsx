import { useMemo } from 'react';
import { SeasonSeries, VARIABLE } from '../components/charts/charts';
import { Compare } from '../components/Compare';
import { RampLegend } from '../components/Legend';
import { CoverageNote, ErrorState, Loading, PageHeader, periodName, PeriodUnavailable, Section, Segmented, Select, Unavailable } from '../components/ui';
import type { Variable } from '../data/types';
import { difference, pairedStats } from '../lib/analysis';
import { day, km2, num, pct, signed } from '../lib/format';
import { diffRamp, sharedRamp } from '../lib/layers';
import { findPeriod, useDataset, usePeriod, useVariable, years } from '../state/dataset';

export default function Seasonal() {
  const { catalog } = useDataset();
  const { year, params, update } = usePeriod();
  const v = (['lst', 'ndvi', 'ndbi'].includes(params.get('variable') ?? '') ? params.get('variable') : 'lst') as Variable;
  const info = VARIABLE[v];
  const dry = findPeriod(catalog, year, 'dry')!;
  const wet = findPeriod(catalog, year, 'wet')!;
  const a = useVariable(dry, v);
  const b = useVariable(wet, v);
  const ramp = useMemo(() => sharedRamp(catalog, v), [catalog, v]);
  const both = !!(dry.stats && wet.stats);
  // Wait for both layers of the current selection so a stale raster never enters the difference.
  const result = useMemo(() => {
    if (!both || !a.data || !b.data || a.loading || b.loading || a.data.scale !== b.data.scale) return null;
    const diff = difference(a.data, b.data);
    const stats = pairedStats(a.data, b.data, diff);
    return { diff, stats, ramp: stats && diffRamp(v, stats.p2, stats.p98) };
  }, [a.data, b.data, a.loading, b.loading, both, v]);
  const error = a.error ?? b.error;
  const unit = info.unit && ` ${info.unit}`;
  const rows = (['lst', 'ndvi', 'ndbi'] as const).map((k) => ({ k, d: dry.stats?.[k].mean, w: wet.stats?.[k].mean }));
  const s = result?.stats;
  return (
    <>
      <PageHeader title="Seasonal analysis" lede="Dry season (December to February) against wet season (April to June) of the same year.">
        <Segmented label="Variable" value={v} onChange={(x) => update({ variable: x })} options={[{ value: 'lst', label: 'Temperature' }, { value: 'ndvi', label: 'NDVI' }, { value: 'ndbi', label: 'NDBI' }]} />
        <Select label="Analysis year" value={year} onChange={(y) => update({ year: String(y) })}
          options={years(catalog).map((y) => ({ value: y, label: `${y}${(['dry', 'wet'] as const).some((q) => findPeriod(catalog, y, q)!.status === 'unavailable') ? ' (one season missing)' : ''}` })).reverse()} />
      </PageHeader>
      <CoverageNote period={dry} /><CoverageNote period={wet} />
      {error && <div className="mb-4"><ErrorState title="A map layer did not load" message={error} onRetry={() => { a.retry(); b.retry(); }} /></div>}
      <Section title={`${info.name}, ${year}`} note="The three maps move together. Both seasons use the same colour scale.">
        <Compare sides={[
          { title: periodName(dry), raster: a.data, loading: a.loading, ramp, empty: dry.stats ? undefined : <PeriodUnavailable period={dry} /> },
          { title: periodName(wet), raster: b.data, loading: b.loading, ramp, empty: wet.stats ? undefined : <PeriodUnavailable period={wet} /> },
          { title: 'Difference, wet minus dry', raster: result?.diff ?? null, loading: both && !result, ramp: result?.ramp ?? undefined, empty: both ? undefined : <Unavailable title="No difference map">Both seasons need reliable data.</Unavailable> },
        ]} />
        <div className="mt-3 grid gap-6 md:grid-cols-2">
          <RampLegend title={info.name} ramp={ramp} />
          {result?.ramp && <RampLegend title={`Difference in ${info.short}`} ramp={result.ramp} />}
        </div>
      </Section>
      <div className="my-5 grid gap-5 lg:grid-cols-2">
        <Section title="Paired comparison" note="Only pixels observed in both seasons are used, so differing cloud gaps do not bias the result.">
          {!both ? <Unavailable title="Not available for this year">One season has no reliable data.</Unavailable> : !s ? <Loading label="Comparing pixels" /> : (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3" data-testid="paired">
              {[['Dry mean', num(s.meanA, info.digits + 1) + unit], ['Wet mean', num(s.meanB, info.digits + 1) + unit], ['Wet minus dry', signed(s.mean, info.digits + 1) + unit],
                ['Middle 96% of pixels', `${signed(s.p2, info.digits)} to ${signed(s.p98, info.digits)}${unit}`], ['Compared area', km2((s.n * catalog.grid.resolution ** 2) / 1e6, 0)], ['Share of municipality', pct((s.n * catalog.grid.resolution ** 2) / 1e6 / catalog.area.km2, 0)]]
                .map(([k, x]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-display text-xl font-bold tracking-tight">{x}</dd></div>)}
            </dl>
          )}
          <p className="mt-4 text-sm text-muted">
            Season means depend on which clear days the satellite captured. In {year}, the wet composite uses {wet.scenes.filter((x) => x.used).map((x) => day(x.date)).join('; ') || 'no usable scenes'}.
            Clear wet-season scenes often fall in early April, before the main rains.
          </p>
        </Section>
        <Section title={`All indicators, ${year}`} note="Municipal means over each season's own observed area">
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th scope="col">Indicator</th><th scope="col" className="num">Dry</th><th scope="col" className="num">Wet</th><th scope="col" className="num">Wet minus dry</th></tr></thead>
            <tbody>
              {rows.map(({ k, d, w }) => <tr key={k}><td>{VARIABLE[k].name}{VARIABLE[k].unit && ` (${VARIABLE[k].unit})`}</td><td className="num">{num(d, k === 'lst' ? 1 : 3)}</td><td className="num">{num(w, k === 'lst' ? 1 : 3)}</td><td className="num">{signed(d != null && w != null ? w - d : null, k === 'lst' ? 1 : 3)}</td></tr>)}
              <tr><td>Heat island intensity (°C)</td><td className="num">{signed(dry.stats?.suhi?.intensity)}</td><td className="num">{signed(wet.stats?.suhi?.intensity)}</td><td className="num">{signed(dry.stats?.suhi && wet.stats?.suhi ? wet.stats.suhi.intensity - dry.stats.suhi.intensity : null)}</td></tr>
              <tr><td>Clear coverage</td><td className="num">{pct(dry.coverage, 0)}</td><td className="num">{pct(wet.coverage, 0)}</td><td /></tr>
            </tbody>
          </table></div>
        </Section>
      </div>
      <SeasonSeries catalog={catalog} title={`Mean ${info.short} by season, all years`} pick={(x) => x[v].mean} digits={v === 'lst' ? 0 : 2} unit={info.unit} />
    </>
  );
}
