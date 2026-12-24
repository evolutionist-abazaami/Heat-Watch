import { useMemo, useState } from 'react';
import type { Raster } from '../data/types';
import { paintClasses, paintRamp, type Ramp } from '../lib/color';
import { HeatMap, MapSync } from './HeatMap';
import { Loading } from './ui';

export interface Side { title: string; raster: Raster | null; loading?: boolean; ramp?: Ramp; colors?: Record<number, string>; empty?: React.ReactNode }

/** Maps that pan and zoom together. */
export function Compare({ sides, className = 'h-[380px]' }: { sides: Side[]; className?: string }) {
  const [sync] = useState(() => new MapSync());
  return (
    <div className={`grid gap-4 ${sides.length === 3 ? 'xl:grid-cols-3' : ''} ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
      {sides.map((s, i) => <Pane key={i} side={s} sync={sync} className={className} />)}
    </div>
  );
}

function Pane({ side, sync, className }: { side: Side; sync: MapSync; className: string }) {
  const { raster, ramp, colors } = side;
  const canvas = useMemo(() => (!raster ? null : ramp ? paintRamp(raster, ramp) : colors ? paintClasses(raster, colors) : null), [raster, ramp, colors]);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 text-[15px] font-semibold">{side.title}</figcaption>
      {side.empty ? <div className={className}>{side.empty}</div> : (
        <div className="relative">
          <HeatMap label={side.title} canvas={canvas} sync={sync} showPlaces={false} className={`overflow-hidden rounded-lg ${className}`} />
          {side.loading && <Loading label="Loading layer" className="absolute inset-x-0 top-0 min-h-9 rounded-t-lg bg-white/85" />}
        </div>
      )}
    </figure>
  );
}
