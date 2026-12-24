import type { Map as MlMap } from 'maplibre-gl';
import { Download, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { HeatMap } from '../components/HeatMap';
import { ClassLegend, RampLegend } from '../components/Legend';
import { CoverageNote, ErrorState, Loading, periodName, PeriodPicker, PeriodUnavailable, Segmented, Select } from '../components/ui';
import { VARIABLE } from '../components/charts/charts';
import { loadRaster, pixelIndex, valueAt } from '../data/raster';
import type { HotspotProps, Variable } from '../data/types';
import { paintClasses, paintRamp } from '../lib/color';
import { composeMap, downloadCanvas } from '../lib/export';
import { dtemp, num, pct, signed, temp } from '../lib/format';
import { classColors, classItems, PERSISTENCE_RAMP, REFERENCE_COLORS, REFERENCE_ITEMS, sharedRamp, type LayerId } from '../lib/layers';
import { landCoverFor, loadVariable, useAsync, useDataset, usePeriod } from '../state/dataset';

const LAYERS: { value: LayerId; label: string }[] = [
  { value: 'lst', label: 'Land surface temperature' }, { value: 'ndvi', label: 'Vegetation index (NDVI)' }, { value: 'ndbi', label: 'Built-up index (NDBI)' },
  { value: 'lulc', label: 'Land cover' }, { value: 'persistence', label: 'Heat persistence, all years' }, { value: 'reference', label: 'Urban and rural reference areas' },
];
interface Point { lon: number; lat: number; zoom?: number }

export default function MapPage() {
  const { catalog, hotspots, places } = useDataset();
  const { period, season, year, params, update } = usePeriod();
  const layer = (LAYERS.find((l) => l.value === params.get('layer'))?.value ?? 'lst') as LayerId;
  const [visible, setVisible] = useState(true);
  const [opacity, setOpacity] = useState(85);
  const [basemap, setBasemap] = useState(true);
  const [showHot, setShowHot] = useState(true);
  const [showPlaces, setShowPlaces] = useState(true);
  const [showBoundary, setShowBoundary] = useState(true);
  const [stretch, setStretch] = useState<'shared' | 'period'>('shared');
  const [point, setPoint] = useState<Point | null>(null);
  const [focus, setFocus] = useState<Point | null>(null);
  const [query, setQuery] = useState('');
  const [exportError, setExportError] = useState(false);
  const map = useRef<MlMap | null>(null);

  const isVariable = layer in VARIABLE;
  const cover = landCoverFor(catalog, year);
  const path = isVariable ? period.rasters?.[layer as Variable] : layer === 'lulc' ? cover?.raster : layer === 'persistence' ? catalog.persistence[season]?.raster : catalog.reference_areas.raster;
  const raster = useAsync(path ?? null, () => (isVariable ? loadVariable(catalog, period, layer as Variable) : loadRaster(path!)));
  const ramp = useMemo(() => {
    if (layer === 'persistence') return PERSISTENCE_RAMP;
    if (!isVariable) return null;
    return sharedRamp(catalog, layer as Variable, stretch === 'period' && period.stats ? [period.id] : undefined);
  }, [catalog, layer, isVariable, stretch, period]);
  const canvas = useMemo(() => {
    if (!raster.data || !visible || !path) return null;
    return ramp ? paintRamp(raster.data, ramp) : paintClasses(raster.data, layer === 'lulc' ? classColors(catalog) : REFERENCE_COLORS);
  }, [raster.data, ramp, visible, layer, catalog, path]);
  const hot = useMemo(() => ({ ...hotspots, features: hotspots.features.filter((f) => f.properties.season === season) }), [hotspots, season]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const coords = q.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
    if (coords) return [{ label: `Go to ${coords[1]}, ${coords[2]}`, lat: Number(coords[1]), lon: Number(coords[2]) }];
    return [
      ...places.features.filter((f) => f.properties.name.toLowerCase().includes(q)).map((f) => ({ label: f.properties.name, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] })),
      ...hot.features.filter((f) => `hotspot ${f.properties.id} ${f.properties.near}`.toLowerCase().includes(q)).map((f) => ({ label: `Hotspot ${f.properties.id}, near ${f.properties.near}`, lon: f.properties.lon, lat: f.properties.lat })),
    ].slice(0, 8);
  }, [query, places, hot]);

  const go = (p: Point) => { setPoint(p); setFocus({ ...p }); setQuery(''); };
  const legendItems = layer === 'lulc' ? classItems(catalog) : REFERENCE_ITEMS;
  const title = LAYERS.find((l) => l.value === layer)!.label;
  const when = layer === 'reference' ? 'Fixed for all periods' : layer === 'persistence' ? `${catalog.seasons[season].label}s, ${catalog.persistence[season]?.periods ?? 0} periods` : layer === 'lulc' ? String(year) : periodName(period);

  const save = async () => {
    if (!map.current) return;
    try {
      const sheet = composeMap(map.current.getCanvas(), {
        title: `${catalog.kind === 'demonstration' ? 'DEMONSTRATION DATA: ' : ''}${title}, ${catalog.area.name}`,
        subtitle: `${when}. ${catalog.area.region}`,
        source: `Source: Heat Watch, processed ${catalog.processed} from ${catalog.metadata.satellite}. Boundary: geoBoundaries (CC BY 4.0).${basemap ? ' Basemap: OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors.' : ''}`,
        legend: ramp ? { kind: 'ramp', label: `${title} (${ramp.unit || 'index'})`, stops: ramp.stops, ticks: [ramp.min, (ramp.min + ramp.max) / 2, ramp.max].map((v) => num(v, ramp.digits)) } : { kind: 'classes', items: legendItems },
      });
      await downloadCanvas(sheet, `heat-watch-map-${layer}-${layer === 'lulc' ? year : period.id}`);
      setExportError(false);
    } catch { setExportError(true); }
  };

  return (
    <div className="flex flex-col lg:h-screen lg:flex-row">
      <h1 className="sr-only">Interactive heat map</h1>
      <div className="relative h-[62vh] min-h-96 min-w-0 shrink-0 lg:h-full lg:flex-1 lg:shrink">
        <HeatMap label={`${title} map. Click a location to inspect it.`} canvas={canvas} opacity={opacity / 100} basemap={basemap} showBoundary={showBoundary} showPlaces={showPlaces}
          hotspots={showHot ? hot : null} marker={point} focus={focus} onPick={(lon, lat) => setPoint({ lon, lat })} onMap={(m) => { map.current = m; }} className="h-full" />
        {raster.loading && <Loading label={`Loading ${title.toLowerCase()}`} className="absolute left-3 top-3 min-h-10 rounded-lg bg-white px-3.5 font-medium shadow" />}
        {!path && <div className="absolute inset-x-4 top-4 mx-auto max-w-md rounded-lg bg-white shadow">
          {isVariable ? <PeriodUnavailable period={period} /> : <p className="p-4 text-sm">No {title.toLowerCase()} layer exists for {year}. Cloud cover left too few clear dry-season pixels to classify.</p>}
        </div>}
        {raster.error && <div className="absolute inset-x-4 top-4 mx-auto max-w-md"><ErrorState title="The map layer did not load" message={raster.error} onRetry={raster.retry} /></div>}
        {point && <Inspect key={`${point.lon},${point.lat}`} point={point} onClose={() => setPoint(null)} />}
      </div>
      <aside aria-label="Map controls" className="w-full shrink-0 space-y-5 overflow-y-auto border-line bg-panel p-5 max-lg:border-t lg:h-full lg:w-[360px] lg:border-l">
        <div className="relative">
          <label className="mb-1 block text-[13px] font-medium text-muted" htmlFor="search">Find a place, hotspot or coordinates (lat, lon)</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-muted" aria-hidden />
            <input id="search" className="field w-full pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Abesim" autoComplete="off"
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) go(results[0]); if (e.key === 'Escape') setQuery(''); }} />
          </div>
          {query.trim() && (
            <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-line bg-white shadow-lg">
              {results.map((r) => <li key={r.label}><button className="w-full px-3 py-2 text-left text-sm hover:bg-page" onClick={() => go(r)}>{r.label}</button></li>)}
              {!results.length && <li className="px-3 py-2 text-sm text-muted">No match in the municipality</li>}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-3"><PeriodPicker /></div>
        {isVariable && <CoverageNote period={period} />}
        <Select label="Map layer" value={layer} options={LAYERS} onChange={(v) => update({ layer: v })} />
        {ramp ? <RampLegend title={title} ramp={ramp} /> : <ClassLegend title={title} items={legendItems} />}
        {isVariable && period.stats && <Segmented label="Colour scale" value={stretch} onChange={setStretch} options={[{ value: 'shared', label: 'Same for all periods' }, { value: 'period', label: 'This period' }]} />}
        <fieldset className="space-y-2.5 border-t border-line pt-4 text-[15px]">
          <legend className="float-left mb-2.5 w-full text-[13px] font-medium text-muted">Visibility</legend>
          <Check label={title} checked={visible} onChange={setVisible} />
          <Check label={`Persistent hotspots (${hot.features.length})`} checked={showHot} onChange={setShowHot} />
          <Check label="Municipal boundary" checked={showBoundary} onChange={setShowBoundary} />
          <Check label="Place markers" checked={showPlaces} onChange={setShowPlaces} />
          <Check label="Street basemap" checked={basemap} onChange={setBasemap} />
        </fieldset>
        <label className="block text-[13px] font-medium text-muted">Layer opacity, {opacity}%
          <input type="range" className="block w-full accent-accent" min={10} max={100} step={5} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
        </label>
        <button className="btn w-full" onClick={save} disabled={!canvas}><Download size={16} aria-hidden />Download map (PNG)</button>
        {exportError && <p role="alert" className="text-sm text-[#b42318]">The map image could not be created. Turn off the street basemap and try again.</p>}
        <HotList items={hot.features.map((f) => f.properties)} periods={catalog.persistence[season]?.periods} onPick={(h) => { setShowHot(true); go({ lon: h.lon, lat: h.lat, zoom: 14 }); }} />
      </aside>
    </div>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="clear-both flex items-center gap-2.5"><input type="checkbox" className="size-[18px] accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

function HotList({ items, periods, onPick }: { items: HotspotProps[]; periods?: number; onPick: (h: HotspotProps) => void }) {
  const { catalog } = useDataset();
  const [all, setAll] = useState(false);
  const m = catalog.hotspot_method;
  return (
    <section className="border-t border-line pt-5">
      <h2 className="text-lg font-bold">Persistent heat hotspots</h2>
      <p className="mt-1 mb-3 text-sm text-muted">Areas of {m.min_area_ha} ha or more that exceeded the municipal mean by {m.sd} standard deviations in at least {pct(m.persistence, 0)} of {periods ?? 0} seasons.</p>
      {!items.length && <p className="text-sm">No area meets the definition for this season.</p>}
      <ul className="divide-y divide-line text-[15px]">
        {(all ? items : items.slice(0, 6)).map((h) => (
          <li key={h.id}><button className="-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-page" onClick={() => onPick(h)}>
            <span className="flex justify-between font-semibold"><span>{h.id}, near {h.near}</span><span className="text-heat tabular-nums">{dtemp(h.anomaly)}</span></span>
            <span className="text-sm text-muted">{num(h.area_ha, 0)} ha, mostly {catalog.classes.find((c) => c.key === h.land_cover)!.label.toLowerCase()}</span>
          </button></li>
        ))}
      </ul>
      {items.length > 6 && <button className="btn mt-2 w-full" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
    </section>
  );
}

function Inspect({ point, onClose }: { point: Point; onClose: () => void }) {
  const { catalog } = useDataset();
  const { period, year } = usePeriod();
  const i = pixelIndex(catalog.grid, point.lon, point.lat);
  const cover = landCoverFor(catalog, year);
  const data = useAsync(`${period.id}:${cover?.raster}`, async () => {
    const [lst, ndvi, ndbi] = period.rasters ? await Promise.all((['lst', 'ndvi', 'ndbi'] as const).map((v) => loadVariable(catalog, period, v))) : [null, null, null];
    return { lst, ndvi, ndbi, lulc: cover ? await loadRaster(cover.raster) : null, area: await loadRaster(catalog.reference_areas.raster) };
  });
  const inside = i != null && data.data && valueAt(data.data.area, i) !== null;
  const get = (r: typeof data.data extends null ? never : NonNullable<typeof data.data>['lst']) => (r && i != null ? valueAt(r, i) : null);
  const d = data.data;
  const lst = d && get(d.lst);
  const cls = d && get(d.lulc);
  const s = period.stats;
  const row = (k: string, v: string, note?: string) => (
    <div className="flex justify-between gap-4 border-b border-line py-1.5 last:border-0"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}{note && <span className="block text-xs font-normal text-muted">{note}</span>}</dd></div>
  );
  return (
    <section aria-label="Location details" aria-live="polite" className="absolute bottom-8 left-3 z-10 max-h-[calc(100%-3rem)] w-[min(320px,calc(100%-1.5rem))] overflow-y-auto rounded-xl border border-line bg-white p-4 text-sm shadow-lg">
      <div className="mb-1 flex items-center justify-between"><h2 className="text-lg font-bold">Location details</h2><button className="rounded p-1.5 hover:bg-page" onClick={onClose} aria-label="Close location details"><X size={16} /></button></div>
      {data.error ? <ErrorState title="Values did not load" message={data.error} onRetry={data.retry} /> : !d ? <Loading label="Reading pixel values" className="min-h-24" /> : (
        <dl>
          {row('Latitude, longitude', `${num(point.lat, 5)}, ${num(point.lon, 5)}`)}
          {!inside ? <p className="py-2">This point is outside Sunyani Municipality, so no values are available.</p> : <>
            {row('Period', periodName(period))}
            {row('Surface temperature', temp(lst))}
            {row('Versus municipal mean', lst != null && s ? dtemp(lst - s.lst.mean) : 'Unavailable', s ? `Mean ${temp(s.lst.mean)}` : undefined)}
            {row('NDVI', num(get(d.ndvi), 2), s ? `Mean ${num(s.ndvi.mean, 2)}` : undefined)}
            {row('NDBI', signed(get(d.ndbi), 2), s ? `Mean ${signed(s.ndbi.mean, 2)}` : undefined)}
            {row('Land cover', catalog.classes.find((c) => c.id === cls)?.label ?? 'Unavailable', cover ? String(year) : undefined)}
            {lst == null && <p className="pt-2 text-xs text-muted">No clear, reliable observation here in this period. Cloud, shadow or high temperature uncertainty removed it.</p>}
          </>}
        </dl>
      )}
    </section>
  );
}
