export function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export type Cell = string | number | null | undefined;
export interface Table { columns: string[]; rows: Cell[][] }

const escape = (v: Cell) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const toCsv = (t: Table) => [t.columns, ...t.rows].map((r) => r.map(escape).join(',')).join('\r\n') + '\r\n';
export const downloadCsv = (t: Table, name: string) =>
  download(new Blob(['\ufeff', toCsv(t)], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('The image could not be encoded'))), 'image/png'));

const FONT = '"Hanken Grotesk Variable", "Segoe UI", sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/** Draws a chart's SVG with its title, legend and source on a white canvas. */
export async function chartToCanvas(svg: SVGSVGElement, title: string, source: string, legend: { label: string; color: string }[] = []): Promise<HTMLCanvasElement> {
  const { width, height } = svg.getBoundingClientRect();
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  copy.style.fontFamily = 'Segoe UI, sans-serif';
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await image.decode();
  const pad = 20;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `600 16px ${FONT}`;
  const titles = wrap(ctx, title, width);
  ctx.font = `11px ${FONT}`;
  const sources = wrap(ctx, source, width);
  const top = pad + titles.length * 21 + (legend.length ? 24 : 6);
  const total = top + height + 10 + sources.length * 15 + pad / 2;
  canvas.width = (width + pad * 2) * 2;
  canvas.height = total * 2;
  ctx.scale(2, 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width + pad * 2, total);
  ctx.fillStyle = '#17202a';
  ctx.font = `600 16px ${FONT}`;
  titles.forEach((t, i) => ctx.fillText(t, pad, pad + 14 + i * 21));
  ctx.font = `12px ${FONT}`;
  let x = pad;
  for (const l of legend) {
    ctx.fillStyle = l.color;
    ctx.fillRect(x, top - 17, 11, 11);
    ctx.fillStyle = '#17202a';
    ctx.fillText(l.label, x + 16, top - 7);
    x += ctx.measureText(l.label).width + 34;
  }
  ctx.drawImage(image, pad, top, width, height);
  ctx.fillStyle = '#56616c';
  ctx.font = `11px ${FONT}`;
  sources.forEach((t, i) => ctx.fillText(t, pad, top + height + 20 + i * 15));
  return canvas;
}

export async function downloadCanvas(c: HTMLCanvasElement, name: string) { download(await toBlob(c), `${name}.png`); }

export interface MapSheet {
  title: string; subtitle: string; source: string;
  legend: { kind: 'ramp'; label: string; stops: string[]; ticks: string[] } | { kind: 'classes'; items: { color: string; label: string }[] };
}

/** Lays a map image out with a title, legend, north arrow and source line. */
export function composeMap(map: HTMLCanvasElement, sheet: MapSheet, W = 1400): HTMLCanvasElement {
  const pad = 40;
  const w = W - pad * 2;
  const h = Math.round((map.height / map.width) * w);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `17px ${FONT}`;
  const sources = wrap(ctx, sheet.source, w);
  canvas.width = W;
  ctx.font = `17px ${FONT}`; // setting canvas.width reset it
  // Class legends wrap onto as many rows as the width needs.
  const items: { color: string; label: string; x: number; row: number }[] = [];
  let next = { x: pad, row: 0 };
  if (sheet.legend.kind === 'classes') for (const i of sheet.legend.items) {
    const width = ctx.measureText(i.label).width + 56;
    if (next.x > pad && next.x + width - 30 > W - pad) next = { x: pad, row: next.row + 1 };
    items.push({ ...i, ...next });
    next = { ...next, x: next.x + width };
  }
  const extra = Math.max(0, next.row - 1) * 28;
  canvas.height = 125 + h + 110 + extra + sources.length * 24;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.fillStyle = '#17202a';
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText(sheet.title, pad, 56);
  ctx.fillStyle = '#56616c';
  ctx.font = `20px ${FONT}`;
  ctx.fillText(sheet.subtitle, pad, 92);
  ctx.drawImage(map, pad, 115, w, h);
  ctx.strokeStyle = '#17202a';
  ctx.strokeRect(pad, 115, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.fillRect(pad + 16, 131, 44, 68);
  ctx.fillStyle = '#17202a';
  ctx.beginPath(); ctx.moveTo(pad + 38, 139); ctx.lineTo(pad + 49, 169); ctx.lineTo(pad + 27, 169); ctx.fill();
  ctx.font = `600 18px ${FONT}`;
  ctx.fillText('N', pad + 32, 190);
  const y = 115 + h + 24;
  ctx.font = `17px ${FONT}`;
  if (sheet.legend.kind === 'ramp') {
    const { stops, ticks, label } = sheet.legend;
    ctx.fillText(label, pad, y + 14);
    const g = ctx.createLinearGradient(pad, 0, pad + 520, 0);
    stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
    ctx.fillStyle = g;
    ctx.fillRect(pad, y + 22, 520, 18);
    ctx.fillStyle = '#17202a';
    ticks.forEach((t, i) => {
      ctx.textAlign = i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center';
      ctx.fillText(t, pad + (520 * i) / (ticks.length - 1), y + 60);
    });
    ctx.textAlign = 'left';
  } else {
    for (const i of items) {
      ctx.fillStyle = i.color;
      ctx.fillRect(i.x, y + 6 + i.row * 28, 18, 18);
      ctx.fillStyle = '#17202a';
      ctx.fillText(i.label, i.x + 26, y + 21 + i.row * 28);
    }
  }
  ctx.fillStyle = '#56616c';
  sources.forEach((t, i) => ctx.fillText(t, pad, y + 92 + extra + i * 24));
  return canvas;
}
