import { readFileSync, writeFileSync } from 'node:fs';
const R = '/Users/rojanthapa/Desktop/Projects/mappa-temporis/';
const { geoEqualEarth, geoPath } = await import(R + 'node_modules/d3-geo/src/index.js');
const { feature } = await import(R + 'node_modules/topojson-client/src/index.js').catch(() => import(R + 'node_modules/topojson-client/dist/topojson-client.js')).then((m) => m.default ?? m);
export function engraved(W, H, year, { focus = null, id = 'm', seas = false, scale = 1 } = {}) {
  const index = JSON.parse(readFileSync(R + 'apps/explorer/public/atlas/world.atlas.json')).chunks; const c = index.find((x) => year >= x.from && year <= x.to);
  const topo = JSON.parse(readFileSync(R + 'apps/explorer/public/atlas/world/' + c.url)); const land = feature(topo, topo.objects.land), pol = feature(topo, topo.objects.polities).features;
  const p = geoEqualEarth(); p.rotate([-11, 0]).fitExtent([[W * 0.012, 0], [W * 0.988, H]], { type: 'MultiPoint', coordinates: [[-168, 8], [189, 8]] });
  const [, top] = p([0, 79]), [, bottom] = p([0, -56]); const [tx, ty] = p.translate(); p.translate([tx, ty + (H - (bottom - top)) / 2 - top]);
  const path = geoPath(p).digits(1), L = path(land); const INK = '#2B2420', PAPER = '#EFE6D2';
  const rings = [[13, .16], [9.4, .26], [6.2, .4], [3.4, .6]].map(([w, a]) => `<path d="${L}" fill="none" stroke="${INK}" stroke-opacity="${a}" stroke-width="${(w + .9) * scale}" stroke-linejoin="round"/><path d="${L}" fill="none" stroke="${PAPER}" stroke-width="${w * scale}" stroke-linejoin="round"/>`).join('');
  const alive = pol.filter((q) => q.properties.f <= year && q.properties.t >= year).map((q) => ({ q, a: path.area(q) })).sort((a, b) => b.a - a.a);
  const states = alive.map(({ q }, i) => { const d = path(q); if (!d) return ''; const col = q.properties.c ?? '#A08F6C', me = focus && q.properties.l === focus, dim = focus && !me;
    return `<clipPath id="${id}${i}"><path d="${d}"/></clipPath><path d="${d}" fill="${col}" fill-opacity="${me ? .5 : dim ? .1 : .2}"/><path d="${d}" clip-path="url(#${id}${i})" fill="none" stroke="${col}" stroke-opacity="${me ? .95 : dim ? .35 : .72}" stroke-width="${(me ? 7 : 5) * scale}"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="${(me ? .9 : .5) * scale}" ${me ? '' : `stroke-dasharray="${1.1 * scale} ${1.5 * scale}"`} stroke-linecap="round"/>`; }).join('');
  const sea = seas ? [['Pacific Ocean', -140, 2], ['Atlantic Ocean', -32, 6], ['Indian Ocean', 79, -18]].map(([t, x, y]) => { const [a, b] = p([x, y]); return `<text x="${a}" y="${b}" text-anchor="middle" font-family="'SS4'" font-style="italic" font-size="${11 * scale}" letter-spacing="${1.4 * scale}" fill="${INK}" fill-opacity=".72">${t}</text>`; }).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${rings}<path d="${L}" fill="#F4ECDB" stroke="${INK}" stroke-width="${.8 * scale}" stroke-linejoin="round"/>${states}${sea}</svg>`;
}
if (process.argv[2]) { writeFileSync('map-small.svg', engraved(324, 152, 117, { focus: 'roman-empire' })); writeFileSync('map-large.svg', engraved(900, 423, 117, { id: 'b', seas: true, scale: 1.5 })); }
