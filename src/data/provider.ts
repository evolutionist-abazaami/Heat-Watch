import type { Catalog, Dataset, Hotspots, Places, Sample } from './types';

/** Where processed results come from. Pages never know which implementation is active. */
export interface DataProvider {
  readonly name: string;
  loadDataset(): Promise<Dataset>;
  /** Absolute URL of a raster or sample file listed in the catalog. */
  fileUrl(path: string): string;
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  // Static hosts often answer unknown paths with index.html and status 200.
  if (response.headers.get('content-type')?.includes('text/html')) throw new Error(`${url} was not found`);
  return response.json() as Promise<T>;
}

export function assertCatalog(value: unknown): Catalog {
  const c = value as Catalog | null;
  if (!c || c.schema !== 1 || !Array.isArray(c.periods)) {
    throw new Error('No processed dataset was found, or its format is not supported by this version.');
  }
  return c;
}

export class BundledProvider implements DataProvider {
  readonly name = 'Bundled dataset';
  constructor(private base = '/data/') {}
  fileUrl(path: string) { return this.base + path; }
  async loadDataset(): Promise<Dataset> {
    const catalog = assertCatalog(await getJson(this.fileUrl('catalog.json')));
    const [boundary, hotspots, places] = await Promise.all([
      getJson<GeoJSON.FeatureCollection>(this.fileUrl(catalog.vectors.boundary)),
      getJson<Hotspots>(this.fileUrl(catalog.vectors.hotspots)),
      getJson<Places>(this.fileUrl(catalog.vectors.places)),
    ]);
    return { catalog, boundary, hotspots, places };
  }
}

export class SupabaseProvider implements DataProvider {
  readonly name = 'Supabase';
  private folder = '';
  constructor(private url: string, private key: string) { this.url = url.replace(/\/$/, ''); }
  fileUrl(path: string) { return `${this.url}/storage/v1/object/public/heat-watch/${this.folder}/${path}`; }
  async loadDataset(): Promise<Dataset> {
    const { createClient } = await import('@supabase/supabase-js');
    const { data, error } = await createClient(this.url, this.key).rpc('current_release');
    if (error) throw new Error(`Supabase: ${error.message}`);
    if (!data) throw new Error('Supabase is connected, but no Heat Watch release has been published yet.');
    this.folder = data.folder;
    return { catalog: assertCatalog(data.catalog), boundary: data.boundary, hotspots: data.hotspots, places: data.places };
  }
}

export function createProvider(env: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string }): DataProvider {
  return env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY
    ? new SupabaseProvider(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
    : new BundledProvider();
}

export const provider = createProvider(import.meta.env ?? {});
export const loadSamples = (path: string) => getJson<Sample[]>(provider.fileUrl(path));
