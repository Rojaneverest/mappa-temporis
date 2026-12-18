// Translation is in stage pixels. Pinch and wheel keep the same detail under the pointer.
export function inspect(page: HTMLElement) {
  const studio = page.querySelector<HTMLElement>('.studio')!;
  const stage = page.querySelector<HTMLElement>('.stage')!;
  const img = stage.querySelector('img')!;
  const expand = page.querySelector<HTMLButtonElement>('#expand')!;
  const reset = page.querySelector<HTMLButtonElement>('[data-mag="0"]')!;
  let scale = 1, x = 0, y = 0;
  const bound = (v: number, limit: number) => Math.min(Math.max(0,limit), Math.max(-Math.max(0,limit),v));
  const draw = () => {
    x = bound(x, (img.clientWidth * scale - stage.clientWidth) / 2);
    y = bound(y, (img.clientHeight * scale - stage.clientHeight) / 2);
    img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    reset.textContent = `${Math.round(100*scale)}%`;
    stage.style.cursor = scale === 1 ? 'zoom-in' : 'grab';
  };
  function zoom(factor: number, px = 0, py = 0) {
    const next = Math.min(8, Math.max(1,scale * factor));
    x = px - (px - x) * next / scale;
    y = py - (py - y) * next / scale;
    scale = next;
    draw();
  }
  const observer = new ResizeObserver(draw);
  observer.observe(stage);
  observer.observe(img);
  page.querySelectorAll<HTMLButtonElement>('[data-mag]').forEach(b => b.onclick = () => zoom(Number(b.dataset.mag)));
  expand.onclick = () => {
    const full = studio.classList.toggle('expanded');
    expand.setAttribute('aria-pressed',String(full));
    expand.setAttribute('aria-label',full ? 'Show object details' : 'Expand object');
    page.querySelector<HTMLElement>('.interpretation')!.inert = full;
    page.scrollTop = 0;
  };
  function keys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch(e.key) {
      case 'Escape': if (studio.classList.contains('expanded')) expand.click(); else zoom(0); break;
      case '0': zoom(0); break;
      case '+': case '=': zoom(1.5); break;
      case '-': zoom(1/1.5); break;
      case 'ArrowLeft': x+=55; break;
      case 'ArrowRight': x-=55; break;
      case 'ArrowUp': y+=55; break;
      case 'ArrowDown': y-=55; break;
      default: return;
    }
    draw();
    e.preventDefault();
  }
  window.addEventListener('keydown',keys);
  function point(e: MouseEvent) {
    const box = stage.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width/2, y: e.clientY - box.top - box.height/2 };
  }
  stage.addEventListener('wheel',e=>{
    e.preventDefault();
    const p = point(e);
    zoom(Math.exp(-Math.sign(e.deltaY)*Math.min(.28,Math.abs(e.deltaY)*.003)),p.x,p.y);
  },{passive:false});
  const touches = new Map<number, {x:number; y:number}>();
  function gesture() {
    const [a,b] = touches.values();
    return b ? {x:(a!.x+b.x)/2,y:(a!.y+b.y)/2,d:Math.hypot(a!.x-b.x,a!.y-b.y)} : {...a!,d:0};
  }
  let tap = false;
  stage.onpointerdown = e => {
    stage.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,point(e));
    tap = touches.size === 1;
  };
  stage.onpointermove = e => {
    if (!touches.has(e.pointerId)) return;
    const before = gesture(), p = point(e);
    if (tap && Math.hypot(p.x-before.x,p.y-before.y)<4) return;
    tap = false;
    touches.set(e.pointerId,p);
    const after = gesture();
    x += after.x-before.x;
    y += after.y-before.y;
    zoom(before.d && after.d ? after.d/before.d : 1,after.x,after.y);
  };
  stage.onpointerup = e => {
    touches.delete(e.pointerId);
    const p = point(e);
    if (tap) zoom(scale === 1 ? 2 : 0,p.x,p.y);
    tap = false;
  };
  stage.onlostpointercapture = e => { touches.delete(e.pointerId); };
  return () => { observer.disconnect(); window.removeEventListener('keydown',keys); };
}

