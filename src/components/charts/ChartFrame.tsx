import { Download, Image as ImageIcon, Table2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ResponsiveContainer } from 'recharts';
import { chartToCanvas, downloadCanvas, downloadCsv, slug, type Table } from '../../lib/export';
import { useDataset } from '../../state/dataset';
import { Section } from '../ui';

export const SOURCE = 'Source: Heat Watch, from Landsat 8/9 Collection 2 Level-2 (USGS).';
export const AXIS = { tick: { fill: '#56616c', fontSize: 13 }, stroke: '#b9beb6', tickLine: false } as const;
export const GRID = { stroke: '#e6e8e3', vertical: false } as const;
export const TIP = { contentStyle: { borderRadius: 8, border: '1px solid #dcdfd9', fontSize: 13, padding: '6px 10px' }, isAnimationActive: false } as const;

export function DataTable({ table, caption }: { table: Table; caption: string }) {
  return (
    <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="tbl">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{table.columns.map((c, i) => <th key={c} scope="col" className={i ? 'num' : ''}>{c}</th>)}</tr></thead>
        <tbody>
          {table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'num' : ''}>{v ?? 'n/a'}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** A chart with its legend, table twin and exports. Every chart in the app goes through here. */
export function ChartFrame({ title, note, table, legend = [], height = 280, children, className }: {
  title: string; note?: ReactNode; table: Table; legend?: { label: string; color: string }[]; height?: number; children: ReactNode; className?: string;
}) {
  const { catalog } = useDataset();
  const host = useRef<HTMLDivElement>(null);
  const [asTable, setAsTable] = useState(false);
  const [failed, setFailed] = useState(false);
  const png = async () => {
    const svg = host.current?.querySelector<SVGSVGElement>('svg.recharts-surface');
    try {
      const demo = catalog.kind === 'demonstration' ? 'DEMONSTRATION DATA. ' : '';
      await downloadCanvas(await chartToCanvas(svg!, demo + title, SOURCE, legend), `heat-watch-${slug(title)}`);
      setFailed(false);
    } catch { setFailed(true); }
  };
  return (
    <Section title={title} note={note} className={className} actions={
      <div className="-mr-2 flex max-sm:-ml-2">
        <button className="btn-quiet" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}><Table2 size={15} aria-hidden />{asTable ? 'Chart' : 'Table'}</button>
        <button className="btn-quiet" disabled={asTable} onClick={png} aria-label={`Download ${title} as PNG`}><ImageIcon size={15} aria-hidden />PNG</button>
        <button className="btn-quiet" onClick={() => downloadCsv(table, `heat-watch-${slug(title)}`)} aria-label={`Download ${title} as CSV`}><Download size={15} aria-hidden />CSV</button>
      </div>
    }>
      {failed && <p role="alert" className="mb-2 text-sm text-[#b42318]">The image could not be created. Use CSV instead.</p>}
      {asTable ? <DataTable table={table} caption={title} /> : (
        <>
          {legend.length > 1 && (
            <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
              {legend.map((l) => <li key={l.label} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: l.color }} />{l.label}</li>)}
            </ul>
          )}
          <div ref={host} style={{ height }} role="img" aria-label={`${title}. Use the Table button for values.`}>
            <ResponsiveContainer width="100%" height="100%">{children as never}</ResponsiveContainer>
          </div>
        </>
      )}
    </Section>
  );
}
