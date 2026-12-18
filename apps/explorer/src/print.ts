// Taking the chart away (decision 89): a link to the view, copied (or shown to copy by hand where the browser will
// not), a printed sheet, and a picture of the view to keep. The sheet and the picture are the chart as it is drawn
// now, under a title with its years, and with the credits of every picture on it: the chart is printed, never
// redrawn without its sources. Nothing is sent anywhere.
import './print.css';

export interface Sheet {
  /** What the view shows: its page, or its region and years. */
  title: string;
  /** Its years, top to bottom. */
  years: string;
  url: string;
  /** "Caption: credit, licence", one for each picture in sight. */
  credits: string[];
}

/** Copy a link; false if the browser would not, so that it can be shown to copy by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* not allowed here: try the older way */ }
  const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

/**
 * The chart from its canvas: the year ruler joined to the part of the chart in sight (what lies under a sheet is
 * left out), the frame's bottom edge included. Spans are in CSS pixels across the canvas.
 */
export function cut(canvas: HTMLCanvasElement, spans: [number, number][], h: number): HTMLCanvasElement {
  const k = canvas.width / Math.max(1, canvas.clientWidth), out = document.createElement('canvas');
  const parts = spans.map(([a, b]) => [Math.round(a * k), Math.round(b * k)] as const).filter(([a, b]) => b > a);
  out.width = parts.reduce((w, [a, b]) => w + b - a, 0);
  out.height = Math.round(h * k);
  const ctx = out.getContext('2d')!;
  let x = 0;
  for (const [a, b] of parts) { ctx.drawImage(canvas, a, 0, b - a, out.height, x, 0, b - a, out.height); x += b - a; }
  return out;
}

const FACE = { caps: "'Cinzel UI', Georgia, serif", serif: "'Book UI', Georgia, serif" };
const INK = '#2B2420', SOFT = '#6B5F55', PAPER = '#F4EEDF', RED = '#B8392D';

/** Lines of text no wider than `w`. */
function lines(ctx: CanvasRenderingContext2D, text: string, w: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > w && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** The view as one picture: a title and its years over the chart, the link and the credits under it. */
export function picture(chart: HTMLCanvasElement, sheet: Sheet): HTMLCanvasElement {
  const k = Math.max(1, chart.width / 1400), pad = Math.round(36 * k), W = chart.width + 2 * pad;
  const out = document.createElement('canvas'), probe = out.getContext('2d')!;
  const small = Math.round(15 * k), lh = Math.round(21 * k);
  probe.font = `italic 400 ${small}px ${FACE.serif}`;
  const foot = [`Mappa Temporis, a map of time · ${sheet.url}`, ...(sheet.credits.length ? [`Pictures: ${sheet.credits.join('; ')}.`] : []),
    'Borders of the world map: Cliopatria, Seshat Global History Databank (CC BY 4.0). Every source is listed under Credits in the atlas.']
    .flatMap((t) => lines(probe, t, W - 2 * pad));
  const head = Math.round(96 * k), H = head + chart.height + pad + foot.length * lh + pad;
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = SOFT;
  ctx.font = `500 ${Math.round(13 * k)}px ${FACE.serif}`;
  ctx.fillText('MAPPA TEMPORIS', pad, Math.round(30 * k));
  ctx.fillStyle = INK;
  ctx.font = `600 ${Math.round(30 * k)}px ${FACE.caps}`;
  ctx.fillText(sheet.title, pad, Math.round(64 * k));
  ctx.fillStyle = RED;
  ctx.font = `500 ${Math.round(17 * k)}px ${FACE.serif}`;
  ctx.fillText(sheet.years, pad, Math.round(86 * k));
  ctx.drawImage(chart, pad, head);
  ctx.fillStyle = SOFT;
  ctx.font = `italic 400 ${small}px ${FACE.serif}`;
  foot.forEach((t, i) => ctx.fillText(t, pad, head + chart.height + pad + i * lh + small));
  return out;
}

/** Save a picture as a file the reader keeps. */
export function download(canvas: HTMLCanvasElement, name: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

/** Lay the printed sheet out of sight, for the browser's own printing (⌘P as well as the index's "Print"). */
export function lay(chart: HTMLCanvasElement, sheet: Sheet) {
  document.getElementById('print-sheet')?.remove();
  const el = Object.assign(document.createElement('section'), { id: 'print-sheet' });
  el.setAttribute('aria-hidden', 'true');
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  el.innerHTML = `<header><p class="over">Mappa Temporis</p><h1>${esc(sheet.title)}</h1><p class="years">${esc(sheet.years)}</p></header>
    <img alt="" src="${chart.toDataURL('image/png')}">
    <footer><p>Printed from Mappa Temporis, a map of time: ${esc(sheet.url)}</p>
      ${sheet.credits.length ? `<p>Pictures: ${sheet.credits.map(esc).join('; ')}.</p>` : ''}
      <p>Borders of the world map: Cliopatria, Seshat Global History Databank (CC BY 4.0). Every source is listed under Credits in the atlas.</p></footer>`;
  document.body.append(el);
}

export function unlay() {
  document.getElementById('print-sheet')?.remove();
}
