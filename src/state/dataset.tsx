import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { provider } from '../data/provider';
import { loadRaster } from '../data/raster';
import type { Catalog, Dataset, Period, Raster, Season, Variable } from '../data/types';
import { ErrorState, Loading } from '../components/ui';

const Context = createContext<Dataset | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    provider.loadDataset().then(setData, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  if (error) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorState title="Satellite data unavailable" message={`${error} No values are shown, because Heat Watch only displays processed observations.`} onRetry={load} />
      </div>
    );
  }
  if (!data) return <Loading label="Loading processed satellite dataset" className="min-h-screen" />;
  return <Context value={data}>{children}</Context>;
}

export function useDataset(): Dataset {
  const value = use(Context);
  if (!value) throw new Error('useDataset must be used inside DatasetProvider');
  return value;
}

export const findPeriod = (c: Catalog, year: number, season: Season) => c.periods.find((p) => p.year === year && p.season === season);
export const years = (c: Catalog) => [...new Set(c.periods.map((p) => p.year))];
export { landCoverFor } from '../lib/select';

export function defaultPeriod(c: Catalog): Period {
  const newest = [...c.periods].reverse();
  return newest.find((p) => p.status === 'ok' && p.season === 'dry') ?? newest.find((p) => p.stats) ?? newest[0];
}

/** Year and season live in the URL so any view can be shared or bookmarked. */
export function usePeriod() {
  const { catalog } = useDataset();
  const [params, setParams] = useSearchParams();
  const fallback = useMemo(() => defaultPeriod(catalog), [catalog]);
  const season: Season = params.get('season') === 'wet' ? 'wet' : params.get('season') === 'dry' ? 'dry' : fallback.season;
  const wanted = Number(params.get('year'));
  const year = years(catalog).includes(wanted) ? wanted : fallback.year;
  const update = useCallback(
    (next: Record<string, string>) =>
      setParams((old) => {
        const merged = new URLSearchParams(old);
        for (const [k, v] of Object.entries(next)) merged.set(k, v);
        return merged;
      }, { replace: true }),
    [setParams],
  );
  return { year, season, period: findPeriod(catalog, year, season)!, params, update };
}

export type Async<T> = { data: T | null; error: string | null; loading: boolean };

/** Runs a keyed async job, keeps the previous result while reloading and ignores stale answers. */
export function useAsync<T>(key: string | null, job: () => Promise<T>): Async<T> & { retry: () => void } {
  const [state, setState] = useState<Async<T> & { key: string | null }>({ data: null, error: null, loading: false, key: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) {
      setState({ data: null, error: null, loading: false, key: null });
      return;
    }
    let live = true;
    setState((s) => ({ ...s, error: null, loading: true }));
    job().then(
      (data) => live && setState({ data, error: null, loading: false, key }),
      (e: Error) => live && setState({ data: null, error: e.message, loading: false, key }),
    );
    return () => { live = false; };
    // The key fully describes the job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function loadVariable(c: Catalog, p: Period, v: Variable): Promise<Raster> {
  if (!p.rasters) return Promise.reject(new Error('No raster exists for this period'));
  return loadRaster(p.rasters[v], c.layers[v].scale, c.layers[v].nodata);
}

export function useVariable(p: Period | undefined, v: Variable) {
  const { catalog } = useDataset();
  return useAsync(p?.rasters ? p.rasters[v] : null, () => loadVariable(catalog, p!, v));
}
export const useClassRaster = (path: string | null | undefined) => useAsync(path ?? null, () => loadRaster(path!));
