import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { useDataset } from '../state/dataset';

// The bundler has to emit the worker as its own file.
maplibregl.setWorkerUrl(workerUrl);

const BASEMAP = 'https://tiles.openfreemap.org/styles/positron';
const PLAIN: maplibregl.StyleSpecification = {
  version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9ebe7' } }],
};

/** Keeps several maps on the same view. */
export class MapSync {
  private maps = new Set<maplibregl.Map>();
  private busy = false;
  add(map: maplibregl.Map) {
    this.maps.add(map);
    const move = () => {
      if (this.busy) return;
      this.busy = true;
      const view = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
      for (const other of this.maps) if (other !== map) other.jumpTo(view);
      this.busy = false;
    };
    map.on('move', move);
    return () => { map.off('move', move); this.maps.delete(map); };
  }
}

export interface HeatMapProps {
  label: string;
  /** Painted analysis raster, or null when there is nothing to show. */
  canvas: HTMLCanvasElement | null;
  opacity?: number;
  basemap?: boolean;
  showBoundary?: boolean;
  showPlaces?: boolean;
  hotspots?: GeoJSON.FeatureCollection | null;
  marker?: { lon: number; lat: number } | null;
  focus?: { lon: number; lat: number; zoom?: number } | null;
  sync?: MapSync;
  onPick?: (lon: number, lat: number) => void;
  onMap?: (map: maplibregl.Map | null) => void;
  className?: string;
}

export function HeatMap(props: HeatMapProps) {
  const { label, canvas, opacity = 0.85, basemap = true, showBoundary = true, showPlaces = true, hotspots, marker, focus, sync, className = 'h-96' } = props;
  const { catalog, boundary, places } = useDataset();
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Bumped whenever a style finishes loading, because a new style drops all custom layers.
  const [styleVersion, setStyleVersion] = useState(0);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let m: maplibregl.Map;
    const [w, s, e, n] = catalog.area.bounds;
    try {
      m = new maplibregl.Map({
        container: host.current!, style: PLAIN, bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 24 },
        minZoom: 8, maxZoom: 17, maxBounds: [[w - 0.6, s - 0.6], [e + 0.6, n + 0.6]], pitchWithRotate: false, dragRotate: false,
        canvasContextAttributes: { preserveDrawingBuffer: true }, attributionControl: { compact: true },
        cooperativeGestures: false,
      });
    } catch {
      setFailed('This browser could not start WebGL, which the interactive map needs. Statistics, charts and downloads still work.');
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    m.getCanvas().setAttribute('aria-label', label);
    m.on('style.load', () => setStyleVersion((v) => v + 1));
    m.on('click', (ev) => latest.current.onPick?.(ev.lngLat.lng, ev.lngLat.lat));
    m.on('error', (ev) => console.warn('Map:', ev.error?.message));
    const unsync = sync?.add(m);
    setMap(m);
    latest.current.onMap?.(m);
    return () => { unsync?.(); latest.current.onMap?.(null); m.remove(); setMap(null); };
    // The map is created once per mount; later prop changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The analysis must stay usable if the third-party basemap is unreachable.
  useEffect(() => {
    if (!map) return;
    let live = true;
    setOffline(false);
    if (!basemap) { map.setStyle(PLAIN, { diff: false }); return; }
    fetch(BASEMAP).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then(
      (style) => live && map.setStyle(style, { diff: false }),
      () => live && setOffline(true),
    );
    return () => { live = false; };
  }, [map, basemap]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    // Rasters go under the basemap's labels.
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol' && !l.id.startsWith('hw-'))?.id;
    if (map.getLayer('hw-raster')) map.removeLayer('hw-raster');
    if (map.getSource('hw-raster')) map.removeSource('hw-raster');
    if (!canvas) return;
    const before = map.getLayer('hw-boundary') ? (map.getLayer('hw-hot-fill') ? 'hw-hot-fill' : 'hw-boundary') : firstLabel;
    map.addSource('hw-raster', { type: 'image', url: canvas.toDataURL(), coordinates: catalog.grid.corners as [[number, number], [number, number], [number, number], [number, number]] });
    map.addLayer({ id: 'hw-raster', type: 'raster', source: 'hw-raster', paint: { 'raster-opacity': latest.current.opacity ?? 0.85, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, before);
  }, [map, styleVersion, canvas, catalog]);

  useEffect(() => {
    if (map?.getLayer('hw-raster')) map.setPaintProperty('hw-raster', 'raster-opacity', opacity);
  }, [map, opacity, canvas, styleVersion]);

  useEffect(() => {
    if (!map || !styleVersion) return;
    for (const id of ['hw-hot-fill', 'hw-hot-line', 'hw-boundary', 'hw-places', 'hw-places-dot']) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of ['hw-hot', 'hw-boundary', 'hw-places']) if (map.getSource(id)) map.removeSource(id);
    const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    if (hotspots) {
      map.addSource('hw-hot', { type: 'geojson', data: hotspots });
      map.addLayer({ id: 'hw-hot-fill', type: 'fill', source: 'hw-hot', paint: { 'fill-color': '#131d29', 'fill-opacity': 0.12 } }, firstLabel);
      map.addLayer({ id: 'hw-hot-line', type: 'line', source: 'hw-hot', paint: { 'line-color': '#131d29', 'line-width': 1.8 } }, firstLabel);
    }
    map.addSource('hw-boundary', { type: 'geojson', data: boundary });
    map.addLayer({ id: 'hw-boundary', type: 'line', source: 'hw-boundary', layout: { visibility: showBoundary ? 'visible' : 'none' }, paint: { 'line-color': '#131d29', 'line-width': 1.6 } }, firstLabel);
    map.addSource('hw-places', { type: 'geojson', data: places });
    map.addLayer({ id: 'hw-places-dot', type: 'circle', source: 'hw-places', layout: { visibility: showPlaces ? 'visible' : 'none' }, paint: { 'circle-radius': 3, 'circle-color': '#fff', 'circle-stroke-color': '#131d29', 'circle-stroke-width': 1.3 } });
  }, [map, styleVersion, hotspots, boundary, places, showBoundary, showPlaces]);

  useEffect(() => {
    if (!map || !marker) return;
    const pin = new maplibregl.Marker({ color: '#131d29', scale: 0.8 }).setLngLat([marker.lon, marker.lat]).addTo(map);
    return () => { pin.remove(); };
  }, [map, marker]);

  useEffect(() => {
    if (map && focus) map.jumpTo({ center: [focus.lon, focus.lat], zoom: focus.zoom ?? 14 });
  }, [map, focus]);

  if (failed) return <div className={`flex items-center justify-center bg-page p-6 text-center text-sm text-muted ${className}`}>{failed}</div>;
  return (
    <div className={`relative ${className}`} role="region" aria-label={label}>
      <div ref={host} className="h-full w-full" />
      {offline && <p className="absolute left-2 top-2 rounded-lg bg-white px-2.5 py-1.5 text-[13px] font-medium">Street basemap unreachable. Analysis layers are unaffected.</p>}
    </div>
  );
}
