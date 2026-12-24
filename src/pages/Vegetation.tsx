import { useMemo, useState } from 'react';
import { Relation, SeasonSeries } from '../components/charts/charts';
import { Compare } from '../components/Compare';
import { RampLegend } from '../components/Legend';
import { CoverageNote, ErrorState, Loading, PageHeader, periodName, PeriodPicker, PeriodUnavailable, Section, Select, Stat, Unavailable, yearOptions } from '../components/ui';
import { loadSamples } from '../data/provider';
import type { Raster } from '../data/types';
import { areaAtOrBelow, difference, pairedStats } from '../lib/analysis';
import { dtemp, km2, num, pct, signed } from '../lib/format';
import { diffRamp, sharedRamp } from '../lib/layers';
import { findPeriod, useAsync, useDataset, usePeriod, useVariable } from '../state/dataset';

export default function Vegetation() {
  const { catalog } = useDataset();
  const { period, season, params, update } = usePeriod();
  const earlier = catalog.periods.filter((p) => p.season === season && p.year < period.year);
  const base = findPeriod(catalog, Number(params.get('base')), season);
  const baseline = base && base.year < period.year ? base : earlier.find((p) => p.status === 'ok') ?? null;
  const [declineOnly, setDeclineOnly] = useState(false);
  const limit = catalog.thresholds.ndvi_decline;
  const now = useVariable(period, 'ndvi');
  const then = useVariable(baseline ?? undefined, 'ndvi');
  const ramp = useMemo(() => sharedRamp(catalog, 'ndvi'), [catalog]);
  const both = !!(period.stats && baseline?.stats);
  const change = useMemo(() => {
    if (!both || !now.data || !then.data || now.loading || then.loading) return null;
    const diff = difference(then.data, now.data);
    const stats = pairedStats(then.data, now.data, diff);
    const area = areaAtOrBelow(diff, limit, catalog.grid.resolution);
    const masked: Raster = { ...diff, data: Int16Array.from(diff.data, (v) => (v !== diff.nodata && v * diff.scale > limit + 1e-9 ? diff.nodata : v)) };
    return { diff, masked, stats, area, ramp: stats && diffRamp('ndvi', stats.p2, stats.p98) };
  }, [both, now.data, then.data, now.loading, then.loading, limit, catalog]);
  const samples = useAsync(period.samples ?? null, () => loadSamples(period.samples!));
  const s = period.stats;
  const observed = change?.stats ? (change.stats.n * catalog.grid.resolution ** 2) / 1e6 : 0;
  const error = now.error ?? then.error;
  return (
    <>
      <PageHeader title="Vegetation watch" lede="Vegetation density from NDVI, where it has declined, and how it relates to surface temperature.">
        <PeriodPicker />
        {earlier.length > 0 && baseline && <Select label="Compare with" value={baseline.year} options={yearOptions(catalog, season).filter((o) => o.value < period.year)} onChange={(y) => update({ base: String(y) })} />}
      </PageHeader>
      <CoverageNote period={period} />{baseline && <CoverageNote period={baseline} />}
      {error && <div className="mb-4"><ErrorState title="A vegetation layer did not load" message={error} onRetry={() => { now.retry(); then.retry(); }} /></div>}
      <dl className="panel mb-5 grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-line">
        <Stat label="Mean NDVI" value={num(s?.ndvi.mean, 2)} note={periodName(period)} />
        <Stat label="Vegetated land" value={pct(s?.vegetated_share)} note={`NDVI ${catalog.thresholds.ndvi_vegetated} or more, of observed area`} />
        <Stat label={baseline ? `Change since ${baseline.year}` : 'Change'} value={both && !change ? '…' : signed(change?.stats?.mean, 3)} note="Mean NDVI, shared pixels" />
        <Stat label="Area in decline" value={both && !change ? '…' : km2(change?.area)} note={change ? `NDVI fell by ${num(-limit, 2)} or more, ${pct(change.area / observed, 0)} of compared area` : undefined} />
      </dl>
      <Section title="Vegetation density and change" actions={
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-accent" checked={declineOnly} onChange={(e) => setDeclineOnly(e.target.checked)} />Show only declining areas</label>}>
        <Compare sides={[
          { title: `NDVI, ${periodName(period).toLowerCase()}`, raster: now.data, loading: now.loading, ramp, empty: s ? undefined : <PeriodUnavailable period={period} /> },
          { title: baseline ? `NDVI change, ${baseline.year} to ${period.year}` : 'NDVI change', raster: (declineOnly ? change?.masked : change?.diff) ?? null, loading: both && !change, ramp: change?.ramp ?? undefined,
            empty: both ? undefined : <Unavailable title="No change map">{baseline ? 'Both years need reliable data for this season.' : 'There is no earlier reliable year for this season.'}</Unavailable> },
        ]} className="h-[430px]" />
        <div className="mt-3 grid gap-6 md:grid-cols-2"><RampLegend title="NDVI" ramp={ramp} />{change?.ramp && <RampLegend title="Change in NDVI" ramp={change.ramp} />}</div>
        <p className="mt-3 text-sm text-muted">A two-year comparison mixes lasting vegetation loss with differences in rainfall, burning and image dates. Check several baseline years before drawing conclusions about a location.</p>
      </Section>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <SeasonSeries catalog={catalog} title="Mean NDVI by season" pick={(x) => x.ndvi.mean} digits={2} height={320} />
        {!s?.lst_ndvi ? <Section title="LST versus NDVI"><PeriodUnavailable period={period} /></Section>
          : samples.error ? <ErrorState title="The scatter sample did not load" message={samples.error} onRetry={samples.retry} />
            : samples.data && !samples.loading ? <Relation period={period} samples={samples.data} index="ndvi" fit={s.lst_ndvi} /> : <Loading label="Loading sample" />}
      </div>
      {s?.lst_ndvi && <p className="mt-3 text-sm text-muted">In this period, an NDVI increase of 0.1 goes with a surface temperature difference of {dtemp(s.lst_ndvi.slope / 10, 2)}. This is an association across space, not proof of cause.</p>}
    </>
  );
}
