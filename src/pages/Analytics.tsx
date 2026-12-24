import { ClassTemperature, Histogram, Relation, SeasonSeries, UrbanRuralSeries } from '../components/charts/charts';
import { CoverageNote, ErrorState, Loading, PageHeader, periodName, PeriodPicker, PeriodUnavailable, Section } from '../components/ui';
import { loadSamples } from '../data/provider';
import { downloadCsv } from '../lib/export';
import { num, signed } from '../lib/format';
import { correlationTable } from '../lib/tables';
import { useAsync, useDataset, usePeriod } from '../state/dataset';

const NAMES = { lst: 'Mean LST (°C)', suhi: 'Heat island intensity (°C)', ndvi: 'Mean NDVI', ndbi: 'Mean NDBI' } as const;

export default function Analytics() {
  const { catalog } = useDataset();
  const { period, season } = usePeriod();
  const samples = useAsync(period.samples ?? null, () => loadSamples(period.samples!));
  const s = period.stats;
  const ref = catalog.reference_areas;
  const corr = correlationTable(catalog);
  return (
    <>
      <PageHeader title="Climate analytics" lede="How surface temperature relates to vegetation, built-up land and time."><PeriodPicker /></PageHeader>
      <CoverageNote period={period} />
      {!s ? <PeriodUnavailable period={period} /> : samples.error ? <ErrorState title="The scatter sample did not load" message={samples.error} onRetry={samples.retry} />
        : !samples.data || samples.loading ? <Loading label="Loading sample" className="min-h-96" /> : (
          <div className="grid gap-5 lg:grid-cols-2">
            {s.lst_ndvi && <Relation period={period} samples={samples.data} index="ndvi" fit={s.lst_ndvi} />}
            {s.lst_ndbi && <Relation period={period} samples={samples.data} index="ndbi" fit={s.lst_ndbi} />}
            <ClassTemperature catalog={catalog} period={period} />
            <Histogram period={period} />
          </div>
        )}
      <div className="my-5 grid gap-5 lg:grid-cols-2">
        <UrbanRuralSeries catalog={catalog} season={season} />
        <SeasonSeries catalog={catalog} title="Mean land surface temperature by season" pick={(x) => x.lst.mean} digits={0} unit="°C" />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Section title="Historical change" note="Theil-Sen slope per decade with a 95% interval; Mann-Kendall p-value. Limited and missing seasons are excluded.">
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th scope="col">Indicator</th><th scope="col">Season</th><th scope="col" className="num">Seasons</th><th scope="col" className="num">Per decade</th><th scope="col" className="num">95% interval</th><th scope="col" className="num">p</th></tr></thead>
            <tbody>{(['lst', 'suhi', 'ndvi', 'ndbi'] as const).flatMap((k) => (['dry', 'wet'] as const).map((q) => {
              const t = catalog.trends[q][k];
              return <tr key={k + q}><td>{NAMES[k]}</td><td>{q === 'dry' ? 'Dry' : 'Wet'}</td>{t ? <><td className="num">{t.n}</td><td className="num">{signed(t.slope_per_decade, 2)}</td><td className="num whitespace-nowrap">{signed(t.ci_low, 2)} to {signed(t.ci_high, 2)}</td><td className="num">{t.p < 0.001 ? '<0.001' : num(t.p, 3)}</td></> : <td colSpan={4} className="text-muted">Too few reliable seasons</td>}</tr>;
            }))}</tbody>
          </table></div>
          <p className="mt-3 text-sm text-muted">About a dozen seasons with differing image dates is a short record. An interval that includes zero means no change can be distinguished from year-to-year variation.</p>
        </Section>
        <Section title="Urban and rural reference areas" note={`Fixed for all periods. The ${periodName(period).toLowerCase()} intensity is ${signed(s?.suhi?.intensity)}${s?.suhi ? ' °C' : ''}.`}>
          <dl className="space-y-3 text-sm">
            <div><dt className="font-medium">Urban, {num(ref.urban_km2)} km²</dt><dd className="text-muted">{ref.urban}</dd></div>
            <div><dt className="font-medium">Rural, {num(ref.rural_km2)} km²</dt><dd className="text-muted">{ref.rural}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-muted">The urban area is defined from 2021 data. In earlier years it includes land that had not yet been built on, so part of any rise in intensity reflects urban expansion.</p>
        </Section>
      </div>
      <Section className="mt-5" title="Correlation statistics by period" note="Water is excluded. Cells are 90 m averages. No p-values are given because neighbouring cells are not independent."
        actions={<button className="btn" onClick={() => downloadCsv(corr, 'heat-watch-correlations')}>Download CSV</button>}>
        <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Correlation statistics"><table className="tbl">
          <thead><tr>{corr.columns.map((c, i) => <th key={c} scope="col" className={i > 1 ? 'num' : ''}>{c}</th>)}</tr></thead>
          <tbody>{corr.rows.map((r) => <tr key={`${r[0]}${r[1]}`} className={r[0] === period.year && r[1] === period.season ? 'bg-[#fdf6e6]' : ''}>{r.map((v, i) => <td key={i} className={i > 1 ? 'num' : ''}>{typeof v === 'number' && i > 3 ? num(v, 3) : v ?? 'n/a'}</td>)}</tr>)}</tbody>
        </table></div>
      </Section>
    </>
  );
}
