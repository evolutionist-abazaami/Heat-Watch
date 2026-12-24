import { useMemo, useState } from 'react';
import { LandCoverSeries } from '../components/charts/charts';
import { Compare } from '../components/Compare';
import { ClassLegend } from '../components/Legend';
import { ErrorState, PageHeader, Section, Segmented, Select } from '../components/ui';
import { countKm2, transition } from '../lib/analysis';
import { CHANGE_COLORS, CLASS_COLORS } from '../lib/color';
import { downloadCsv } from '../lib/export';
import { DASH, km2, num, pct, signed } from '../lib/format';
import { classColors, classItems, TRANSITION_COLORS } from '../lib/layers';
import { landCoverFor, useClassRaster, useDataset, usePeriod } from '../state/dataset';

const THEMES = {
  built: { label: 'Built-up', ids: [1], gained: 'New built-up', lost: 'No longer mapped as built-up' },
  vegetation: { label: 'Vegetation', ids: [2, 4], gained: 'Vegetation gained', lost: 'Vegetation lost' },
  agriculture: { label: 'Agriculture', ids: [3], gained: 'New agricultural land', lost: 'No longer agricultural' },
};
type Theme = keyof typeof THEMES;

export default function Growth() {
  const { catalog } = useDataset();
  const { params, update } = usePeriod();
  const list = catalog.land_cover.map((l) => l.year);
  const valid = (k: string, d: number) => (list.includes(Number(params.get(k))) ? Number(params.get(k)) : d);
  const from = valid('from', list[0]);
  const to = valid('to', list.at(-1)!);
  const [theme, setTheme] = useState<Theme>('built');
  const A = landCoverFor(catalog, from)!;
  const B = landCoverFor(catalog, to)!;
  const a = useClassRaster(A.raster);
  const b = useClassRaster(B.raster);
  const colors = useMemo(() => classColors(catalog), [catalog]);
  const t = THEMES[theme];
  const change = useMemo(() => {
    if (!a.data || !b.data || a.loading || b.loading) return null;
    const r = transition(a.data, b.data, (c) => THEMES[theme].ids.includes(c));
    return { r, stable: countKm2(r, 1, catalog.grid.resolution), gained: countKm2(r, 2, catalog.grid.resolution), lost: countKm2(r, 3, catalog.grid.resolution) };
  }, [a.data, b.data, a.loading, b.loading, theme, catalog]);
  const error = a.error ?? b.error;
  const acc = catalog.accuracy;
  const table = {
    columns: ['Land cover', `${from} (km²)`, `${from} (%)`, `${to} (km²)`, `${to} (%)`, 'Change (km²)', 'Change (%)'],
    rows: catalog.classes.map((c) => {
      const [x, y] = [A.classes[c.key], B.classes[c.key]];
      return c.mapped ? [c.label, num(x.km2), num(x.share * 100), num(y.km2), num(y.share * 100), signed(y.km2 - x.km2), x.km2 ? signed(((y.km2 - x.km2) / x.km2) * 100) : 'n/a'] : [c.label, ...Array(6).fill('Not mapped')];
    }),
  };
  const weak = acc.classes.filter((c) => c.users != null && Math.min(c.users, c.producers ?? 0) < 0.5).map((c) => catalog.classes.find((k) => k.key === c.key)!.label);
  const options = list.map((y) => ({ value: y, label: String(y) }));
  return (
    <>
      <PageHeader title="Urban growth" lede="Land cover classified from dry-season Landsat composites, and how it has shifted between any two years.">
        <Select label="From" value={from} options={options.map((o) => ({ ...o, disabled: o.value >= to }))} onChange={(y) => update({ from: String(y) })} />
        <Select label="To" value={to} options={options.map((o) => ({ ...o, disabled: o.value <= from }))} onChange={(y) => update({ to: String(y) })} />
      </PageHeader>
      {error && <div className="mb-4"><ErrorState title="A land cover layer did not load" message={error} onRetry={() => { a.retry(); b.retry(); }} /></div>}
      <Section title={`Land cover, ${from} and ${to}`} note="Maps move together. Each year pools class probabilities with its neighbouring years to suppress noise.">
        <Compare sides={[{ title: String(from), raster: a.data, loading: a.loading, colors }, { title: String(to), raster: b.data, loading: b.loading, colors }]} />
        <div className="mt-3"><ClassLegend items={classItems(catalog)} /></div>
      </Section>
      <Section className="my-5" title="Area by land cover class" actions={<button className="btn" onClick={() => downloadCsv(table, `heat-watch-land-cover-${from}-${to}`)}>Download CSV</button>}>
        <div className="overflow-x-auto"><table className="tbl">
          <thead><tr>{table.columns.map((c, i) => <th key={c} scope="col" className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
          <tbody>{catalog.classes.map((c, i) => (
            <tr key={c.key}>
              <td><span className="mr-2 inline-block size-3 rounded-sm align-[-1px]" style={{ background: c.mapped ? CLASS_COLORS[c.key] : '#d5d8d2' }} />{c.label}</td>
              {c.mapped ? table.rows[i].slice(1).map((v, j) => <td key={j} className="num">{v}</td>) : <td colSpan={6} className="text-muted">{c.method}.</td>}
            </tr>))}</tbody>
        </table></div>
        {weak.length > 0 && <p className="mt-3 text-sm"><strong>Low reliability:</strong> {weak.join(' and ')}. Agreement with the reference maps is below 50% for {weak.length > 1 ? 'these classes' : 'this class'}, so use the areas and changes only as a rough indication.</p>}
      </Section>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Section title={`Where ${t.label.toLowerCase()} land changed, ${from} to ${to}`} actions={
          <Segmented label="Theme" value={theme} onChange={setTheme} options={(Object.keys(THEMES) as Theme[]).map((k) => ({ value: k, label: THEMES[k].label }))} />}>
          <Compare sides={[{ title: `${from} to ${to}`, raster: change?.r ?? null, loading: !change && !error, colors: TRANSITION_COLORS }]} className="h-[420px] xl:h-[560px]" />
          <div className="mt-3"><ClassLegend items={[
            { color: CHANGE_COLORS.stable, label: `Unchanged, ${change ? km2(change.stable) : '…'}` },
            { color: CHANGE_COLORS.gained, label: `${t.gained}, ${change ? km2(change.gained) : '…'}` },
            { color: CHANGE_COLORS.lost, label: `${t.lost}, ${change ? km2(change.lost) : '…'}` }]} /></div>
          {theme === 'built' && <p className="mt-2 text-sm text-muted">Built-up land rarely reverts, so the blue area is mostly classification error. It gives a rough sense of the error in the red area too.</p>}
        </Section>
        <div className="flex min-w-0 flex-col gap-5">
          <LandCoverSeries catalog={catalog} keys={['built', 'agriculture']} title="Built-up and agricultural land" />
          <LandCoverSeries catalog={catalog} keys={['forest', 'grass']} title="Vegetated land" />
        </div>
      </div>
      <Section className="mt-5" title="Classification accuracy" note={`${acc.design}. Reference: ${acc.reference}.`}>
        <>
          <p className="mb-3 text-sm">Overall agreement is <strong>{pct(acc.overall)}</strong> (kappa {num(acc.kappa, 2)}) for {acc.map_year}, from {acc.n.toLocaleString('en')} pixels. This is agreement with another satellite product, not field validation.</p>
          <div className="overflow-x-auto"><table className="tbl max-w-3xl">
            <thead><tr><th scope="col">Class</th><th scope="col" className="num">User&apos;s accuracy</th><th scope="col" className="num">Producer&apos;s accuracy</th><th scope="col" className="num">Reference pixels</th></tr></thead>
            <tbody>{acc.classes.filter((c) => catalog.classes.find((k) => k.key === c.key)!.mapped).map((c) => (
              <tr key={c.key}><td>{catalog.classes.find((k) => k.key === c.key)!.label}</td><td className="num">{c.users == null ? DASH : pct(c.users)}</td><td className="num">{c.producers == null ? DASH : pct(c.producers)}</td><td className="num">{c.reference_n.toLocaleString('en')}</td></tr>))}</tbody>
          </table></div>
        </>
      </Section>
    </>
  );
}
