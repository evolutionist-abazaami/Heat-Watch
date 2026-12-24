import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { builtShare, SeasonSeries } from '../components/charts/charts';
import { HeatMap } from '../components/HeatMap';
import { RampLegend } from '../components/Legend';
import { CoverageNote, ErrorState, Loading, Observations, PageHeader, periodName, PeriodPicker, PeriodUnavailable, Section } from '../components/ui';
import type { PeriodStats } from '../data/types';
import { paintRamp } from '../lib/color';
import { day, dtemp, num, pct, temp } from '../lib/format';
import { sharedRamp } from '../lib/layers';
import { observations } from '../lib/observations';
import { useDataset, usePeriod, useVariable } from '../state/dataset';

export default function Overview() {
  const { catalog, hotspots } = useDataset();
  const { period } = usePeriod();
  const raster = useVariable(period, 'lst');
  const ramp = useMemo(() => sharedRamp(catalog, 'lst'), [catalog]);
  const canvas = useMemo(() => (raster.data ? paintRamp(raster.data, ramp) : null), [raster.data, ramp]);
  const s = period.stats;
  const built = builtShare(catalog, period.year);
  const notes = observations(catalog, hotspots, period);
  const used = period.scenes.filter((x) => x.used);
  return (
    <>
      <PageHeader title="Sunyani surface heat overview" lede="Land surface temperature, vegetation and built-up land across the municipality, measured by Landsat 8 and 9."><PeriodPicker /></PageHeader>
      <CoverageNote period={period} />
      <section className="panel overflow-hidden lg:grid lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]" aria-label={`Reading for ${periodName(period).toLowerCase()}`}>
        <div className="reading flex flex-col bg-navy p-5 text-white sm:p-7">
          <dl data-testid="figures" className="flex flex-1 flex-col">
            <div>
              <dt className="text-[15px] text-white/75">Mean surface temperature, {periodName(period).toLowerCase()}</dt>
              <dd className={`mt-1 font-display font-bold tracking-tight ${s ? 'text-[clamp(3.25rem,2.4rem+2.6vw,4.75rem)] leading-none' : 'text-2xl'}`}>{temp(s?.lst.mean)}</dd>
            </div>
            {s && <HeatScale stats={s} stops={ramp.stops} min={ramp.min} max={ramp.max} />}
            <div className="mt-6 lg:mt-auto lg:pt-6">
              <Reading label="Heat island intensity" note="Urban minus rural mean" value={dtemp(s?.suhi?.intensity)} />
              <Reading label="Maximum" note={s && `98% of land is below ${temp(s.lst.p98)}`} value={temp(s?.lst.max)} />
              <Reading label="Minimum" note={s && `98% of land is above ${temp(s.lst.p2)}`} value={temp(s?.lst.min)} />
              <Reading label="Mean NDVI" note={s && `${pct(s.vegetated_share, 0)} of land at 0.5 or more`} value={num(s?.ndvi.mean, 2)} />
              <Reading label="Built-up area" note={built == null ? 'No land cover map for this year' : `Of the municipality, ${period.year}`} value={pct(built)} />
            </div>
          </dl>
        </div>
        <div className="relative flex min-w-0 flex-col">
          {!s ? <div className="h-full min-h-80 p-5"><PeriodUnavailable period={period} /></div>
            : raster.error ? <div className="p-5"><ErrorState title="The map layer did not load" message={raster.error} onRetry={raster.retry} /></div>
              : <>
                <HeatMap label="Land surface temperature map" canvas={canvas} showPlaces={false} className="h-[420px] lg:h-auto lg:min-h-[560px] lg:flex-1 lg:[&>div]:absolute lg:[&>div]:inset-0" />
                {raster.loading && <Loading label="Loading temperature layer" className="absolute inset-x-0 top-0 min-h-10 bg-white/85" />}
                <Link className="btn absolute top-3 left-3" to={`/map?year=${period.year}&season=${period.season}`}>Open in heat map</Link>
                <div className="border-t border-line p-4 sm:px-6"><RampLegend title="Land surface temperature" ramp={ramp} /></div>
              </>}
        </div>
      </section>
      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <Section title="What this season shows" note="Calculated from the selected period">
          {notes.length ? <Observations notes={notes} columns /> : <PeriodUnavailable period={period} />}
        </Section>
        <Section title="Data behind this view">
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 text-[15px]">
            <dt className="text-muted">Window</dt><dd>{day(period.window[0])} to {day(period.window[1])}</dd>
            <dt className="text-muted">Usable scenes</dt><dd>{used.length} of {period.scenes.length}</dd>
            <dt className="text-muted">Acquired</dt><dd>{used.map((x) => day(x.date)).join('; ') || 'None'}</dd>
            <dt className="text-muted">Clear coverage</dt><dd>{pct(period.coverage, 0)}</dd>
          </dl>
          <Link className="link mt-5 inline-block text-[15px]" to="/methods">Full metadata and methods</Link>
        </Section>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <SeasonSeries catalog={catalog} title="Mean land surface temperature by season" pick={(x) => x.lst.mean} digits={0} unit="°C" />
        <SeasonSeries catalog={catalog} title="Surface urban heat island intensity by season" pick={(x) => x.suhi?.intensity} digits={1} unit="°C" />
      </div>
    </>
  );
}

function Reading({ label, note, value }: { label: string; note?: ReactNode; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-white/15 py-3">
      <dt className="text-[15px] font-medium">{label}{note && <span className="block text-[13px] font-normal text-white/65">{note}</span>}</dt>
      <dd className={value === 'Unavailable' ? 'text-[15px] text-white/65' : 'font-display text-xl font-bold tracking-tight whitespace-nowrap'}>{value}</dd>
    </div>
  );
}

/** Where the rural and urban means fall on the map's own colour scale. */
function HeatScale({ stats, stops, min, max }: { stats: PeriodStats; stops: string[]; min: number; max: number }) {
  if (!stats.suhi) return null;
  const at = (v: number) => Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100));
  const [rural, urban] = [at(stats.suhi.rural), at(stats.suhi.urban)];
  return (
    <div className="mt-7 text-[13px]">
      <div className="relative h-10">
        {([['Rural', stats.suhi.rural, rural], ['Urban', stats.suhi.urban, urban]] as const).map(([k, v, x]) => (
          <div key={k} className={`absolute bottom-0 border-white pb-1 leading-tight ${k === 'Rural' ? 'border-r pr-1.5 text-right' : 'border-l pl-1.5'}`} style={k === 'Rural' ? { right: `${100 - x}%` } : { left: `${x}%` }}>
            <dt className="text-white/75">{k}</dt><dd className="font-semibold whitespace-nowrap">{temp(v)}</dd>
          </div>
        ))}
      </div>
      <div className="h-3 rounded-full" style={{ background: `linear-gradient(to right, ${stops.join(',')})` }} aria-hidden />
    </div>
  );
}
