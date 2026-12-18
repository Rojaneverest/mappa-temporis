// A picture enlarged in its place (decision 85): a sheet of paper laid on the chart, its page still open beside it,
// with the picture's own caption, author, licence and source under it. The wheel, a pinch or a double click look
// closer; a drag moves the picture; Escape, the cross or a click on the chart put it away.
import type { FolioEntry } from '../../../packages/render/src/folio.ts';
import { SHUT } from './marks.ts';
import { esc, inEras } from './words.ts';

export class Plate {
  private el: HTMLElement;
  private stage: HTMLElement;
  private img: HTMLImageElement;
  private caption: HTMLElement;
  private scale = 1;
  private x = 0;
  private y = 0;
  /** The entry shown, if any, and what had the focus before, to give it back. */
  current: string | null = null;
  private opener: HTMLElement | null = null;
  onClose: () => void = () => {};

  constructor(el: HTMLElement) {
    this.el = el;
    el.innerHTML = `<button type="button" class="shut" aria-label="Put the picture away" title="Put the picture away (Esc)">${SHUT}</button>
      <div class="plate-stage"><img alt="" draggable="false"></div><p class="caption"></p>`;
    this.stage = el.querySelector('.plate-stage')!;
    this.img = el.querySelector('img')!;
    this.caption = el.querySelector('.caption')!;
    el.querySelector('.shut')!.addEventListener('click', () => this.close());
    new ResizeObserver(() => this.draw()).observe(this.stage);
    this.img.addEventListener('load', () => this.draw());
    this.bind();
  }

  get open(): boolean { return !this.el.hidden; }

  show(e: FolioEntry) {
    const im = e.image;
    if (!im) return;
    this.current = e.id;
    const id = e.picture ?? e.id, size = Math.max(...im.sizes);
    this.img.src = `${import.meta.env.BASE_URL}img/${esc(id)}/${size}.webp`;
    this.img.alt = im.caption;
    const title = /\s/.test(im.title) && im.title !== im.caption ? `${esc(im.title)}. ` : '';
    this.caption.innerHTML = `<b>${inEras(im.caption)}</b> ${title}${esc(im.credit)}, ${esc(im.license)}${im.url ? `. <a href="${esc(im.url)}" target="_blank" rel="noopener">Source</a>` : ''}`;
    this.scale = 1; this.x = 0; this.y = 0;
    this.opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.el.hidden = false;
    this.draw();
    this.el.querySelector<HTMLElement>('.shut')!.focus({ preventScroll: true });
  }

  close() {
    if (!this.open) return;
    const back = this.el.contains(document.activeElement) ? this.opener : null;
    this.el.hidden = true;
    this.current = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    this.opener = null;
    this.onClose();
  }

  private draw() {
    const bound = (v: number, room: number) => Math.min(Math.max(0, room), Math.max(-Math.max(0, room), v));
    this.x = bound(this.x, (this.img.clientWidth * this.scale - this.stage.clientWidth) / 2);
    this.y = bound(this.y, (this.img.clientHeight * this.scale - this.stage.clientHeight) / 2);
    this.img.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
    this.stage.style.cursor = this.scale === 1 ? 'zoom-in' : 'grab';
  }

  /** Look closer (or less close) at a point given from the middle of the stage, keeping it where it is. */
  private zoom(factor: number, px = 0, py = 0) {
    const next = factor === 0 ? 1 : Math.min(8, Math.max(1, this.scale * factor));
    this.x = px - ((px - this.x) * next) / this.scale;
    this.y = py - ((py - this.y) * next) / this.scale;
    this.scale = next;
    this.draw();
  }

  private bind() {
    const { stage } = this;
    const point = (e: MouseEvent) => {
      const b = stage.getBoundingClientRect();
      return { x: e.clientX - b.left - b.width / 2, y: e.clientY - b.top - b.height / 2 };
    };
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (pinch && e.ctrlKey) return;
      const p = point(e);
      this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.003)), p.x, p.y);
    }, { passive: false });
    stage.addEventListener('dblclick', (e) => { const p = point(e); this.zoom(this.scale > 1.5 ? 0 : 2.5, p.x, p.y); });
    // Safari's trackpad pinch.
    let pinch: number | null = null;
    type Pinch = Event & { scale: number; clientX: number; clientY: number };
    stage.addEventListener('gesturestart', (e) => { e.preventDefault(); pinch = 1; });
    stage.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      const g = e as Pinch, p = point(g as unknown as MouseEvent);
      if (pinch && g.scale > 0) this.zoom(g.scale / pinch, p.x, p.y);
      pinch = g.scale;
    });
    stage.addEventListener('gestureend', (e) => { e.preventDefault(); pinch = null; });
    const touches = new Map<number, { x: number; y: number }>();
    const gesture = () => {
      const [a, b] = touches.values();
      return b ? { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2, d: Math.hypot(a!.x - b.x, a!.y - b.y) } : { ...a!, d: 0 };
    };
    stage.addEventListener('pointerdown', (e) => {
      try { stage.setPointerCapture(e.pointerId); } catch { /* gone already */ }
      touches.set(e.pointerId, point(e));
    });
    stage.addEventListener('pointermove', (e) => {
      if (!touches.has(e.pointerId)) return;
      const before = gesture();
      touches.set(e.pointerId, point(e));
      const after = gesture();
      this.x += after.x - before.x;
      this.y += after.y - before.y;
      if (before.d && after.d) this.zoom(after.d / before.d, after.x, after.y); else this.draw();
    });
    const lift = (e: PointerEvent) => touches.delete(e.pointerId);
    stage.addEventListener('pointerup', lift);
    stage.addEventListener('pointercancel', lift);
    // While the plate is out, its keys come first: Escape puts it away rather than closing the page beneath.
    window.addEventListener('keydown', (e) => {
      if (!this.open || (e.target as HTMLElement)?.closest?.('dialog') || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
      const keys: Record<string, () => void> = {
        Escape: () => this.close(), '0': () => this.zoom(0), '+': () => this.zoom(1.5), '=': () => this.zoom(1.5), '-': () => this.zoom(1 / 1.5),
        ArrowLeft: () => { this.x += 60; this.draw(); }, ArrowRight: () => { this.x -= 60; this.draw(); },
        ArrowUp: () => { this.y += 60; this.draw(); }, ArrowDown: () => { this.y -= 60; this.draw(); },
      };
      const act = keys[e.key];
      if (!act) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      act();
    }, { capture: true });
  }
}
