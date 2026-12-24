import { useState } from 'react';
import { PageHeader, periodName, Section, Select } from '../components/ui';
import type { Period } from '../data/types';
import { day, num, pct } from '../lib/format';
import { LIMITATIONS } from '../lib/report';
import { useDataset } from '../state/dataset';

const STATUS: Record<Period['status'], string> = { ok: 'Good', limited: 'Limited', unavailable: 'Unavailable' };

export default function Methods() {
  const { catalog: c } = useDataset();
  const [season, setSeason] = useState<'all' | 'dry' | 'wet'>('all');
  const [status, setStatus] = useState<'all' | Period['status']>('all');
  const rows = c.periods.filter((p) => (season === 'all' || p.season === season) && (status === 'all' || p.status === status));
  const t = c.thresholds;
  const h = c.hotspot_method;
  const meta: [string, string][] = [
    ['Satellite source', c.metadata.satellite], ['Archive', c.metadata.archive], ['Processing period', `${day(c.periods[0].window[0])} to ${day(c.periods.at(-1)!.window[1])}`], ['Overpass', c.metadata.overpass],
    ['Cloud masking', c.metadata.cloud_mask], ['Composite', c.metadata.composite], ['Spatial resolution', c.metadata.resolution],
    ['Processing status', `${c.kind === 'observed' ? 'Observed satellite data' : 'Demonstration data'}, processed ${day(c.processed)}`],
  ];
  return (
    <>
      <PageHeader title="Data and methods" lede="Where every number comes from, how it was calculated and what it cannot show." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Dataset metadata">
          <dl className="divide-y divide-line text-sm">{meta.map(([k, v]) => <div key={k} className="grid gap-x-4 py-2 sm:grid-cols-[150px_1fr]"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}</dl>
        </Section>
        <Section title="Calculations">
          <dl className="space-y-3 text-sm">
            {[['Surface temperature', 'LST (°C) = (ST_B10 × 0.00341802 + 149) − 273.15'], ['Vegetation index', 'NDVI = (B5 − B4) / (B5 + B4)'], ['Built-up index', 'NDBI = (B6 − B5) / (B6 + B5)'], ['Surface heat island intensity', 'SUHI = mean urban LST − mean rural LST']]
              .map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-mono text-[13px]">{v}</dd></div>)}
            <div><dt className="text-muted">Urban reference, {num(c.reference_areas.urban_km2)} km²</dt><dd>{c.reference_areas.urban}</dd></div>
            <div><dt className="text-muted">Rural reference, {num(c.reference_areas.rural_km2)} km²</dt><dd>{c.reference_areas.rural}</dd></div>
            <div><dt className="text-muted">Persistent hotspot</dt><dd>At least {h.min_area_ha} ha where LST exceeded the municipal mean by {h.sd} standard deviations in {pct(h.persistence, 0)} or more of the well-covered seasons, with at least {h.min_periods} seasons observed.</dd></div>
            <div><dt className="text-muted">Coverage rules</dt><dd>Good: at least {pct(t.coverage_ok, 0)} of the municipality from two or more scenes. Limited: at least {pct(t.coverage_min, 0)}. Below that, no values are published.</dd></div>
          </dl>
        </Section>
        <Section title="Land cover classification" note="Random Forest, 200 trees, on dry-season composites: six reflectance bands, NDVI, NDBI, MNDWI, bare soil index and 5 × 5 pixel means. Each year has its own model, trained on labelled pixels whose spectra changed least since 2020 and 2021. Class probabilities are then averaged with the neighbouring years.">
          <dl className="divide-y divide-line text-sm">{c.classes.map((k) => <div key={k.key} className="py-2"><dt className="font-medium">{k.label}</dt><dd className="text-muted">{k.method}.</dd></div>)}</dl>
          <p className="mt-2 text-sm">Agreement with the reference maps: {pct(c.accuracy.overall)}, kappa {num(c.accuracy.kappa, 2)}.</p>
        </Section>
        <Section title="Limitations"><ul className="list-disc space-y-2 pl-5 text-sm">{LIMITATIONS.map((l) => <li key={l}>{l}</li>)}</ul></Section>
      </div>
      <Section className="mt-5" title="Seasons and scenes" note={`${rows.length} of ${c.periods.length} periods`} actions={<div className="flex gap-2">
        <Select label="Season" value={season} onChange={setSeason} options={[{ value: 'all', label: 'All' }, { value: 'dry', label: 'Dry' }, { value: 'wet', label: 'Wet' }]} />
        <Select label="Coverage" value={status} onChange={setStatus} options={[{ value: 'all', label: 'All' }, { value: 'ok', label: 'Good' }, { value: 'limited', label: 'Limited' }, { value: 'unavailable', label: 'Unavailable' }]} /></div>}>
        {!rows.length && <p className="text-sm text-muted">No periods match these filters.</p>}
        <ul className="divide-y divide-line">{rows.map((p) => (
          <li key={p.id}><details className="py-2 text-sm">
            <summary className="cursor-pointer"><span className="inline-block w-40 font-medium">{periodName(p)}</span><span className="inline-block w-28">{STATUS[p.status]}</span><span className="text-muted">{pct(p.coverage, 0)} clear, {p.scenes.filter((s) => s.used).length} of {p.scenes.length} scenes used</span></summary>
            <div className="overflow-x-auto"><table className="tbl mt-2"><thead><tr><th scope="col">Scene</th><th scope="col">Acquired</th><th scope="col">Satellite</th><th scope="col">Path / row</th><th scope="col" className="num">Scene cloud</th><th scope="col" className="num">Clear in municipality</th><th scope="col">Used</th></tr></thead>
              <tbody>{p.scenes.map((s) => <tr key={s.id}><td>{s.id}</td><td>{day(s.date)}</td><td>{s.platform.replace('landsat-', 'Landsat ')}</td><td>{s.path} / {s.row}</td><td className="num">{num(s.scene_cloud, 0)}%</td><td className="num">{pct(s.clear_fraction, 0)}</td><td>{s.used ? 'Yes' : `No, ${s.rejected}`}</td></tr>)}</tbody></table></div>
          </details></li>))}</ul>
      </Section>
      <Section className="mt-5" title="Data credits">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Landsat 8 and 9 Collection 2, courtesy of the U.S. Geological Survey, accessed through Microsoft Planetary Computer.</li>
          <li>ESA WorldCover 2020 and 2021 (CC BY 4.0). Digital Earth Africa cropland extent 2019 (CC BY 4.0). Copernicus DEM GLO-30.</li>
          <li>Municipal boundary: geoBoundaries, from USAID Ghana HPNO and Ghana Statistical Service, 2019 (CC BY 4.0). It is not a legal survey boundary.</li>
          <li>Place names and basemap: © OpenStreetMap contributors (ODbL), OpenMapTiles, OpenFreeMap.</li>
        </ul>
      </Section>
    </>
  );
}
