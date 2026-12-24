import { AlertTriangle, CircleSlash, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Catalog, Period, Season } from '../data/types';
import { pct } from '../lib/format';
import { periodLabel } from '../lib/select';
import { useDataset, usePeriod, years } from '../state/dataset';

export function Loading({ label, className = 'min-h-40' }: { label: string; className?: string }) {
  return (
    <div role="status" className={`flex items-center justify-center gap-2 text-sm text-muted ${className}`}>
      <LoaderCircle size={18} className="animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="panel border-l-4 border-l-[#b42318] p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={17} aria-hidden /> {title}</p>
      <p className="mt-1 text-muted">{message}</p>
      {onRetry && <button className="btn mt-3" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Unavailable({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#c9d0c8] bg-page p-5 text-center text-sm text-muted">
      <CircleSlash size={20} aria-hidden />
      <p className="font-medium text-ink">{title}</p>
      <div className="max-w-md">{children}</div>
    </div>
  );
}

export function PeriodUnavailable({ period }: { period: Period }) {
  return (
    <Unavailable title={`No reliable data for ${periodLabel(period)}`}>
      Clear pixels cover {pct(period.coverage, 0)} of the municipality from {period.scenes.filter((s) => s.used).length} usable scene(s),
      which is below the publication threshold. Choose another year or season.
    </Unavailable>
  );
}

export { periodLabel as periodName };

export function PageHeader({ title, lede, children }: { title: string; lede: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div>
        <h1 className="text-[clamp(1.75rem,1.2rem+1.8vw,2.5rem)] leading-[1.1] font-bold">{title}</h1>
        <p className="mt-2 max-w-[62ch] text-[17px] text-muted">{lede}</p>
      </div>
      {children && <div className="flex flex-wrap items-end gap-3">{children}</div>}
    </header>
  );
}

export function Section({ title, note, actions, children, className = '' }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 p-4 sm:p-6 ${className}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-lg leading-snug font-bold">{title}</h2>
          {note && <p className="mt-1 max-w-[75ch] text-sm text-muted">{note}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Select<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-[13px] font-medium text-muted">
      {label}
      <select className="field text-ink" value={value}
        onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}>
        {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-[13px] font-medium text-muted">{label}</legend>
      <div className="inline-flex max-w-full flex-wrap rounded-lg border border-[#c9d0c8] bg-white p-[3px]">
        {options.map((o) => (
          <label key={o.value} className={`flex min-h-8 items-center rounded-md px-3 text-sm font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${value === o.value ? 'bg-navy text-white' : 'text-muted hover:text-ink'}`}>
            <input type="radio" className="sr-only" name={label} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const NOTE: Record<Period['status'], string> = { ok: '', limited: ' (limited coverage)', unavailable: ' (no data)' };
export const yearOptions = (c: Catalog, season: Season) =>
  years(c).map((y) => ({ value: y, label: `${y}${NOTE[c.periods.find((p) => p.year === y && p.season === season)!.status]}` })).reverse();

export function PeriodPicker() {
  const { catalog } = useDataset();
  const { year, season, update } = usePeriod();
  return (
    <>
      <Segmented label="Season" value={season} onChange={(v) => update({ season: v })}
        options={[{ value: 'dry', label: 'Dry, Dec–Feb' }, { value: 'wet', label: 'Wet, Apr–Jun' }]} />
      <Select label="Analysis year" value={year} options={yearOptions(catalog, season)} onChange={(v) => update({ year: String(v) })} />
    </>
  );
}

export function CoverageNote({ period }: { period: Period }) {
  if (period.status !== 'limited') return null;
  return (
    <p className="mb-4 flex gap-2.5 rounded-lg border border-[#e6c27a] bg-[#fdf6e6] p-3 text-sm">
      <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
      <span><strong>Limited coverage.</strong> {periodLabel(period)} has clear observations for {pct(period.coverage, 0)} of the municipality
        from {period.scenes.filter((s) => s.used).length} scene(s). Averages describe only the observed area, and this period is left out of trends and hotspots.</span>
    </p>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  const missing = value === 'Unavailable';
  return (
    <div className="min-w-0 px-5 py-4">
      <dt className="text-sm font-medium text-muted">{label}</dt>
      <dd className={missing ? 'text-base font-medium text-muted' : 'font-display text-[1.75rem] leading-tight font-bold tracking-tight'}>{value}</dd>
      {note && <dd className="mt-1 text-[13px] text-muted">{note}</dd>}
    </div>
  );
}

/** Generated findings, set as a ruled list. */
export function Observations({ notes, columns = false }: { notes: string[]; columns?: boolean }) {
  return <ul className={columns ? 'gap-x-10 sm:columns-2' : ''}>{notes.map((n) => <li key={n} className="break-inside-avoid border-t border-line py-3 text-[15px]">{n}</li>)}</ul>;
}
