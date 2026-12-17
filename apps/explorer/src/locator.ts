// The locator: the bottom-right corner of the frame says where you are on the sheet and how deep. The whole chart in
// small, with the part in view, and the sheet's scale, black and white by turns; both can be used to travel.
import { DEPTHS } from './viewer.ts';
import { scaleBar } from './marks.ts';

export class Locator {
  private el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private frame: HTMLElement;
  private bead: HTMLElement;
  private stops: HTMLElement[];
  private sheet: { w: number; h: number };
  onJump: (x: number, y: number) => void = () => {};
  onDepth: (z: number) => void = () => {};

  constructor(el: HTMLElement, sheet: { w: number; h: number }) {
    this.el = el;
    this.sheet = sheet;
    el.innerHTML = `<div class="overview"><canvas></canvas><i></i></div>
      <div class="depths">${scaleBar(216, DEPTHS.length - 1)}<b></b><div>${DEPTHS.map((d) => `<button type="button" data-z="${d.z}">${d.name}</button>`).join('')}</div></div>`;
    this.canvas = el.querySelector('canvas')!;
    this.frame = el.querySelector('.overview i')!;
    this.bead = el.querySelector('.depths b')!;
    this.stops = [...el.querySelectorAll<HTMLElement>('.depths button')];
    el.querySelector('.depths')!.addEventListener('click', (e) => {
      const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z;
      if (z) this.onDepth(Number(z));
    });
    const over = el.querySelector<HTMLElement>('.overview')!;
    const jump = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      this.onJump(((e.clientX - r.left) / r.width) * sheet.w, ((e.clientY - r.top) / r.height) * sheet.h);
    };
    over.addEventListener('pointerdown', (e) => { over.setPointerCapture(e.pointerId); jump(e); });
    over.addEventListener('pointermove', (e) => { if (over.hasPointerCapture(e.pointerId)) jump(e); });
  }

  setMini(bitmap: ImageBitmap) {
    this.canvas.width = bitmap.width;
    this.canvas.height = bitmap.height;
    this.canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
  }

  /** The part of the sheet in view [x, y, w, h], and the zoom factor. */
  set([x, y, w, h]: [number, number, number, number], z: number) {
    // Seeing the whole sheet, there is nothing to locate: only the depths stay.
    this.el.classList.toggle('near', z >= 1.6);
    const pc = (v: number, of: number) => `${Math.max(0, Math.min(100, (v / of) * 100))}%`;
    this.frame.style.cssText = `left:${pc(x, this.sheet.w)};top:${pc(y, this.sheet.h)};right:${pc(this.sheet.w - x - w, this.sheet.w)};bottom:${pc(this.sheet.h - y - h, this.sheet.h)}`;
    // The needle slides along the scale, evenly from one depth to the next.
    let i = DEPTHS.findIndex((d) => d.z > z * 1.001);
    i = i < 0 ? DEPTHS.length - 1 : Math.max(1, i);
    const a = DEPTHS[i - 1]!, b = DEPTHS[i]!, t = Math.max(0, Math.min(1, Math.log(z / a.z) / Math.log(b.z / a.z)));
    this.bead.style.transform = `translateX(${((((i - 1 + t) / (DEPTHS.length - 1)) * (this.bead.parentElement!.clientWidth - 2)) + 1).toFixed(1)}px)`;
    const nearest = t < 0.5 ? i - 1 : i;
    this.stops.forEach((s, k) => { if (k === nearest) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current'); });
  }
}
