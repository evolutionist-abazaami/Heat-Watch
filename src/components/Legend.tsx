import type { Ramp } from '../lib/color';
import { num, signed } from '../lib/format';

export function RampLegend({ title, ramp }: { title: string; ramp: Ramp }) {
  const show = (v: number) => (ramp.signed ? signed(v, ramp.digits) : num(v, ramp.digits));
  const mid = (ramp.min + ramp.max) / 2;
  return (
    <div className="text-[13px]">
      <p className="mb-1.5 font-semibold">{title}{ramp.unit && ` (${ramp.unit})`}</p>
      <div className="h-3 rounded-full" style={{ background: `linear-gradient(to right, ${ramp.stops.join(',')})` }} />
      <div className="mt-1 flex justify-between tabular-nums text-muted"><span>≤ {show(ramp.min)}</span><span>{show(mid)}</span><span>≥ {show(ramp.max)}</span></div>
    </div>
  );
}

export function ClassLegend({ title, items }: { title?: string; items: { color: string; label: string }[] }) {
  return (
    <div className="text-[13px]">
      {title && <p className="mb-1.5 font-semibold">{title}</p>}
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
        {items.map((i) => (
          <li key={i.label} className="flex items-center gap-1.5"><span className="size-3.5 shrink-0 rounded" style={{ background: i.color }} />{i.label}</li>
        ))}
      </ul>
    </div>
  );
}
