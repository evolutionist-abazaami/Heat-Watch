import { FileDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CoverageNote, ErrorState, Observations, PageHeader, periodName, PeriodPicker, PeriodUnavailable, Section } from '../components/ui';
import { provider } from '../data/provider';
import { loadRaster } from '../data/raster';
import { paintClasses, paintRamp } from '../lib/color';
import { composeMap, download, downloadCanvas, downloadCsv } from '../lib/export';
import { num } from '../lib/format';
import { classColors, classItems, sharedRamp } from '../lib/layers';
import { observations } from '../lib/observations';
import { buildReport, keyFigures, SECTIONS, type ReportMap, type SectionKey } from '../lib/report';
import { SOURCE_LINE } from '../lib/source';
import { correlationTable, hotspotTable, landCoverTable, statisticsTable } from '../lib/tables';
import { VARIABLE } from '../components/charts/charts';
import { landCoverFor, loadVariable, useDataset, usePeriod } from '../state/dataset';

export default function Reports() {
  const { catalog, hotspots } = useDataset();
  const { period } = usePeriod();
  const [include, setInclude] = useState(() => new Set(Object.keys(SECTIONS) as SectionKey[]));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const notes = useMemo(() => observations(catalog, hotspots, period), [catalog, hotspots, period]);
  const cover = landCoverFor(catalog, period.year);

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try { await job(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const sheets = async (width?: number): Promise<(ReportMap & { id: string })[]> => {
    const demo = catalog.kind === 'demonstration' ? 'DEMONSTRATION DATA: ' : '';
    const out: (ReportMap & { id: string })[] = [];
    if (period.rasters) for (const v of ['lst', 'ndvi', 'ndbi'] as const) {
      const ramp = sharedRamp(catalog, v);
      const canvas = composeMap(paintRamp(await loadVariable(catalog, period, v), ramp), {
        title: demo + VARIABLE[v].name, subtitle: `${catalog.area.name}, ${periodName(period).toLowerCase()}`, source: SOURCE_LINE,
        legend: { kind: 'ramp', label: VARIABLE[v].unit || 'Index', stops: ramp.stops, ticks: [ramp.min, (ramp.min + ramp.max) / 2, ramp.max].map((x) => num(x, ramp.digits)) },
      }, width);
      out.push({ id: `${v}-${period.id}`, title: `${demo}${VARIABLE[v].name}`, canvas });
    }
    if (cover) out.push({ id: `land-cover-${period.year}`, title: `${demo}Land cover, ${period.year}`, canvas: composeMap(paintClasses(await loadRaster(cover.raster), classColors(catalog)), {
      title: `${demo}Land cover`, subtitle: `${catalog.area.name}, ${period.year}`, source: SOURCE_LINE, legend: { kind: 'classes', items: classItems(catalog) } }, width) });
    return out;
  };
  const pdf = () => run('pdf', async () => {
    const doc = await buildReport(catalog, hotspots, period, include, include.has('maps') ? await sheets(700) : []);
    download(doc.output('blob'), `heat-watch-report-${period.id}.pdf`);
  });
  const maps = () => run('maps', async () => { for (const s of await sheets()) await downloadCanvas(s.canvas, `heat-watch-${s.id}`); });

  const csv = [
    ['Period statistics', 'Every season: LST, NDVI, NDBI, heat island intensity, coverage and scene dates', () => downloadCsv(statisticsTable(catalog), 'heat-watch-period-statistics')],
    ['Land cover areas', 'Area and share by class and year', () => downloadCsv(landCoverTable(catalog), 'heat-watch-land-cover')],
    ['Persistent hotspots', 'Location, area, temperature anomaly and main land cover', () => downloadCsv(hotspotTable(catalog, hotspots), 'heat-watch-hotspots')],
    ['Correlations', 'LST against NDVI and NDBI for every season', () => downloadCsv(correlationTable(catalog), 'heat-watch-correlations')],
  ] as const;
  const files = [
    ...(period.rasters ? (['lst', 'ndvi', 'ndbi'] as const).map((v) => [`${VARIABLE[v].name}, ${period.id}`, period.rasters![v], `Multiply by ${catalog.layers[v].scale}`] as const) : []),
    ...(cover ? [[`Land cover, ${period.year}`, cover.raster, catalog.classes.filter((k) => k.mapped).map((k) => `${k.id} ${k.key}`).join(', ')] as const] : []),
    ['Hotspots (GeoJSON)', catalog.vectors.hotspots, 'WGS 84 polygons'] as const,
    ['Municipal boundary (GeoJSON)', catalog.vectors.boundary, 'WGS 84 polygon'] as const,
  ];
  return (
    <>
      <PageHeader title="Reports" lede="Build a PDF for one season, or download the statistics, maps and rasters behind it."><PeriodPicker /></PageHeader>
      <CoverageNote period={period} />
      {error && <div className="mb-4"><ErrorState title="The download could not be created" message={error} /></div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Section title={`Summary, ${periodName(period).toLowerCase()}`} note="These findings open the PDF report.">
          {!period.stats ? <PeriodUnavailable period={period} /> : <>
            <Observations notes={notes} />
            <table className="tbl mt-5 border-t border-[#aeb7b0]"><tbody>{keyFigures(catalog, period).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="num">{v}</td></tr>)}</tbody></table>
          </>}
        </Section>
        <Section title="PDF research report" note="Choose what to include.">
          <fieldset className="space-y-2 text-sm"><legend className="sr-only">Report sections</legend>
            {(Object.entries(SECTIONS) as [SectionKey, string][]).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={include.has(k)}
                onChange={() => setInclude((old) => { const next = new Set(old); if (!next.delete(k)) next.add(k); return next; })} />{label}</label>))}
          </fieldset>
          <button className="btn btn-primary mt-4 w-full" disabled={!!busy || !include.size} onClick={pdf}><FileDown size={16} aria-hidden />{busy === 'pdf' ? 'Building PDF…' : 'Download PDF report'}</button>
          <button className="btn mt-2 w-full" disabled={!!busy || (!period.rasters && !cover)} onClick={maps}>{busy === 'maps' ? 'Drawing maps…' : 'Download maps (PNG)'}</button>
          <p className="mt-3 text-sm text-muted">Charts can be saved from their own PNG and CSV buttons, for example in <Link className="link" to={`/analytics?year=${period.year}&season=${period.season}`}>Climate analytics</Link>.</p>
        </Section>
        <Section title="Statistics (CSV)" note="All years and seasons">
          <ul className="divide-y divide-line">{csv.map(([t, d, f]) => <li key={t} className="flex items-center justify-between gap-4 py-2.5 text-sm"><div><p className="font-medium">{t}</p><p className="text-muted">{d}</p></div><button className="btn" onClick={f} aria-label={`Download ${t} as CSV`}>CSV</button></li>)}</ul>
        </Section>
        <Section title="GIS data" note={`${catalog.grid.crs}, ${catalog.grid.resolution} m. GeoTIFFs open directly in QGIS or ArcGIS.`}>
          <ul className="divide-y divide-line">{files.map(([t, path, d]) => <li key={path} className="flex items-center justify-between gap-4 py-2.5 text-sm"><div><p className="font-medium">{t}</p><p className="text-muted">{d}</p></div><a className="btn" href={provider.fileUrl(path)} download aria-label={`Download ${t}`}>Download</a></li>)}</ul>
        </Section>
      </div>
    </>
  );
}
