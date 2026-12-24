import type { Catalog, Hotspots, Period } from '../data/types';
import { landCoverFor, periodLabel } from './select';
import { SOURCE_LINE } from './source';
import { day, dtemp, num, pct, signed, temp } from './format';
import { observations } from './observations';

export const SECTIONS = {
  summary: 'Findings and key figures', maps: 'Maps', landcover: 'Land cover', relationships: 'Correlations', trends: 'Multi-year record', hotspots: 'Persistent hotspots', methods: 'Methods, metadata and limitations',
} as const;
export type SectionKey = keyof typeof SECTIONS;

export const LIMITATIONS = [
  'Surface temperature is not air temperature. Roofs, roads and bare soil can be far hotter than the air people feel.',
  'The thermal band is measured at 100 m and resampled to 30 m, so single buildings, streets and small tree stands cannot be resolved.',
  'Landsat passes at about 10:25 local time. Afternoon peaks and night-time heat islands are not observed.',
  'Cloud leaves few wet-season scenes. Season means depend on which clear dates exist and are not true three-month averages.',
  'Surfaces under 20 °C are treated as cloud, because clear mid-morning land in Sunyani is not that cold. Milder contamination from thin cloud, smoke and Harmattan dust can remain and lowers temperatures, mostly in the wet season.',
  'Land cover labels come from other satellite products, not field data. Year-to-year area changes smaller than the class error should not be read as real.',
  'Each year is classified with training pixels that changed little since 2020 and 2021. This keeps years comparable but tends to understate change, including urban growth.',
  'Tree crops such as cashew and cocoa are mapped as forest or dense vegetation. Agricultural land means annual crops.',
  'Correlations describe spatial association and do not prove cause.',
];

export function keyFigures(c: Catalog, p: Period): [string, string][] {
  const s = p.stats;
  return [
    ['Mean land surface temperature', temp(s?.lst.mean)], ['Minimum / maximum', s ? `${temp(s.lst.min)} / ${temp(s.lst.max)}` : 'Unavailable'],
    ['Urban / rural mean', s?.suhi ? `${temp(s.suhi.urban)} / ${temp(s.suhi.rural)}` : 'Unavailable'], ['Surface heat island intensity', dtemp(s?.suhi?.intensity)],
    ['Mean NDVI', num(s?.ndvi.mean, 3)], ['Mean NDBI', signed(s?.ndbi.mean, 3)],
    [`Built-up share, ${p.year}`, pct(landCoverFor(c, p.year)?.classes.built.share)], ['Clear coverage', `${pct(p.coverage, 0)} from ${p.scenes.filter((x) => x.used).length} scenes`],
  ];
}

export interface ReportMap { title: string; canvas: HTMLCanvasElement }

export async function buildReport(c: Catalog, h: Hotspots, p: Period, include: Set<SectionKey>, maps: ReportMap[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 18;
  const W = 210 - M * 2;
  let y = M;
  // The built-in PDF fonts cover Latin-1 only.
  const safe = (t: string) => t.replaceAll('−', '-').replaceAll('ρ', 'rho').replaceAll('–', '-');
  const room = (need: number) => { if (y + need > 279) { doc.addPage(); y = M; } };
  const heading = (t: string, need = 22) => { room(need); doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(20, 32, 46); doc.text(safe(t), M, y + 5); y += 10; };
  const text = (t: string, size = 10, indent = 0) => {
    doc.setFont('helvetica', 'normal').setFontSize(size).setTextColor(23, 32, 42);
    const lines = doc.splitTextToSize(safe(t), W - indent) as string[];
    const step = size * 0.48;
    for (const line of lines) { room(step); doc.text(line, M + indent, y + step * 0.75); y += step; }
    y += 1.6;
  };
  const bullets = (items: string[]) => items.forEach((t) => { room(6); doc.setFillColor(194, 65, 12); doc.circle(M + 1.2, y + 2.4, 0.7, 'F'); text(t, 10, 5); });
  const table = (head: string[], body: string[][]) => {
    autoTable(doc, { startY: y, head: [head.map(safe)], body: body.map((r) => r.map(safe)), margin: { left: M, right: M, bottom: 18 }, theme: 'plain', styles: { fontSize: 9, cellPadding: 1.4, lineColor: [220, 223, 217], lineWidth: { bottom: 0.2 }, textColor: [23, 32, 42] }, headStyles: { fontStyle: 'bold', textColor: [86, 97, 108] } });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  };

  doc.setFillColor(20, 32, 46).rect(0, 0, 210, 40, 'F');
  doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(20).text('Heat Watch', M, 17);
  doc.setFontSize(12).setFont('helvetica', 'normal').text(safe(`Surface heat report: ${c.area.name}, ${periodLabel(p).toLowerCase()}`), M, 26);
  doc.setFontSize(9).text(`Observation window ${day(p.window[0])} to ${day(p.window[1])}. Data processed ${day(c.processed)}.`, M, 33);
  y = 48;
  if (c.kind === 'demonstration') text('DEMONSTRATION DATA. These values are not satellite observations and must not be cited.', 12);

  if (include.has('summary')) {
    heading('Findings');
    const notes = observations(c, h, p);
    if (notes.length) bullets(notes); else text('No reliable observations exist for this period.');
    y += 2;
    heading('Key figures');
    table(['Indicator', 'Value'], keyFigures(c, p));
  }
  if (include.has('maps')) {
    const w = (W - 6) / 2;
    heading('Maps', maps.length ? (maps[0].canvas.height / maps[0].canvas.width) * w + 20 : 22);
    if (!maps.length) text('No map can be drawn, because this period has no reliable data.');
    for (let i = 0; i < maps.length; i += 2) {
      const pair = maps.slice(i, i + 2);
      const hgt = Math.max(...pair.map((m) => (m.canvas.height / m.canvas.width) * w));
      room(hgt + 9);
      pair.forEach((m, k) => {
        const x = M + k * (w + 6);
        doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(23, 32, 42).text(safe(m.title), x, y + 3);
        doc.addImage(m.canvas.toDataURL('image/png'), 'PNG', x, y + 5, w, (m.canvas.height / m.canvas.width) * w, undefined, 'FAST');
      });
      y += hgt + 10;
    }
  }
  if (include.has('landcover')) {
    const a = c.land_cover[0];
    const b = landCoverFor(c, p.year);
    heading('Land cover', b ? 72 : 22);
    if (!b) text(`No land cover map exists for ${p.year}.`);
    else {
      table(['Class', `${a.year} (km²)`, `${b.year} (km²)`, `${b.year} share`], c.classes.map((k) => k.mapped ? [k.label, num(a.classes[k.key].km2), num(b.classes[k.key].km2), pct(b.classes[k.key].share)] : [k.label, 'Not mapped', 'Not mapped', '']));
      text(`Overall agreement with the reference maps is ${pct(c.accuracy.overall)} (kappa ${num(c.accuracy.kappa, 2)}). It is not field validation.`, 9);
    }
  }
  if (include.has('relationships')) {
    heading('Correlation with surface temperature');
    const s = p.stats;
    if (!s?.lst_ndvi || !s.lst_ndbi) text('Unavailable for this period.');
    else table(['Index', 'Pearson r', 'Spearman rho', 'R²', 'Slope (°C per 0.1)', 'Cells'], ([['NDVI', s.lst_ndvi], ['NDBI', s.lst_ndbi]] as const).map(([n, r]) => [n, num(r.pearson, 2), num(r.spearman, 2), num(r.r2, 2), signed(r.slope / 10, 2), r.n.toLocaleString('en')]));
  }
  if (include.has('trends')) {
    heading(`${c.seasons[p.season].label} record`);
    table(['Year', 'Status', 'Coverage', 'Mean LST (°C)', 'SUHI (°C)', 'NDVI', 'NDBI'], c.periods.filter((q) => q.season === p.season).map((q) => [String(q.year), q.status, pct(q.coverage, 0), num(q.stats?.lst.mean), signed(q.stats?.suhi?.intensity), num(q.stats?.ndvi.mean, 2), signed(q.stats?.ndbi.mean, 2)]));
  }
  if (include.has('hotspots')) {
    heading(`Persistent hotspots, ${p.season} seasons`);
    const items = h.features.map((f) => f.properties).filter((x) => x.season === p.season).slice(0, 15);
    if (!items.length) text('No area meets the hotspot definition.');
    else table(['ID', 'Nearest place', 'Lat, lon', 'Area (ha)', 'Anomaly (°C)', 'Seasons hot', 'Main cover'], items.map((x) => [x.id, x.near, `${num(x.lat, 4)}, ${num(x.lon, 4)}`, num(x.area_ha, 0), signed(x.anomaly), pct(x.persistence, 0), c.classes.find((k) => k.key === x.land_cover)!.label]));
  }
  if (include.has('methods')) {
    heading('Methods and metadata');
    const m = c.metadata;
    table(['Item', 'Detail'], [
      ['Satellite source', m.satellite], ['Archive', m.archive], ['Acquisition dates', p.scenes.filter((x) => x.used).map((x) => day(x.date)).join('; ') || 'None usable'], ['Cloud masking', m.cloud_mask], ['Composite', m.composite],
      ['Resolution', m.resolution], ['Surface temperature', 'LST (°C) = (ST_B10 × 0.00341802 + 149) - 273.15'], ['NDVI', '(B5 - B4) / (B5 + B4)'], ['NDBI', '(B6 - B5) / (B6 + B5)'], ['SUHI', 'Mean urban LST - mean rural LST'],
      ['Urban reference', c.reference_areas.urban], ['Rural reference', c.reference_areas.rural], ['Processing status', `${p.status}, processed ${c.processed}`],
    ]);
    heading('Limitations');
    bullets(LIMITATIONS);
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i).setFont('helvetica', 'normal').setFontSize(8).setTextColor(86, 97, 108);
    doc.text(safe(SOURCE_LINE), M, 290);
    doc.text(`${i} / ${pages}`, 210 - M, 290, { align: 'right' });
  }
  return doc;
}
