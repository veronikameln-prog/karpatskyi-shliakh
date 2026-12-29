// Справжні межі масивів для 3D-карти регіонів: node scripts/make-regions-outlines.mjs
// Джерело: OpenStreetMap (ODbL), об'єкти boundary=region + region:type=mountain_area. Ґорґани складені з західних, центральних і східних.
import { writeFileSync } from 'node:fs';

const PARTS = { chornohora: ['way/1457646409'], svydovets: ['way/1274382531'], borzhava: ['relation/18332066'], beskydy: ['relation/19980253'], gorgany: ['relation/19979541', 'relation/19979314', 'way/1290426036'] };
const ids = (type) => Object.values(PARTS).flat().filter((ref) => ref.startsWith(type)).map((ref) => ref.split('/')[1]).join(',');
const response = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'user-agent': 'map-outline/1.0' }, body: new URLSearchParams({ data: `[out:json][timeout:50];(way(id:${ids('way')});relation(id:${ids('relation')}););out geom;` }) });
if (!response.ok) throw new Error(`Overpass відповів ${response.status}, спробуй за хвилину`);
const found = new Map((await response.json()).elements.map((e) => [`${e.type}/${e.id}`, e]));
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
/** Зшиває відрізки межі в замкнені кільця. */
function rings(lines) {
  const left = lines.map((line) => [...line]), done = [];
  while (left.length) {
    const ring = left.shift();
    while (!same(ring[0], ring.at(-1))) {
      const at = left.findIndex((line) => same(line[0], ring.at(-1)) || same(line.at(-1), ring.at(-1))); if (at < 0) throw new Error('Межа не замкнена');
      const [next] = left.splice(at, 1); ring.push(...(same(next[0], ring.at(-1)) ? next : next.reverse()).slice(1));
    }
    done.push(ring);
  }
  return done;
}
/** Рамер — Дуглас — Пекер: прибирає точки, ближчі за limit км до прямої. */
function simplify(line, limit) {
  const [a, b] = [line[0], line.at(-1)], k = Math.cos(a[0] * Math.PI / 180), dx = (b[1] - a[1]) * k, dy = b[0] - a[0], len = dx * dx + dy * dy; let far = 0, at = 0;
  line.forEach((p, i) => { const px = (p[1] - a[1]) * k, py = p[0] - a[0], t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0, d = Math.hypot(px - t * dx, py - t * dy) * 111.32; if (d > far) { far = d; at = i; } });
  return far > limit ? [...simplify(line.slice(0, at + 1), limit).slice(0, -1), ...simplify(line.slice(at), limit)] : [a, b];
}
const out = {};
for (const [id, refs] of Object.entries(PARTS)) {
  // Відрізок, спільний для двох частин, лежить усередині масиву — вона не межа
  const lines = new Map();
  for (const ref of refs) {
    const e = found.get(ref); if (!e) throw new Error(`Немає ${ref}`);
    for (const way of e.type === 'way' ? [{ ref: e.id, geometry: e.geometry }] : e.members.filter((m) => m.type === 'way' && m.role !== 'inner')) {
      const line = way.geometry.map(({ lat, lon }) => [lat, lon]);
      for (let i = 1; i < line.length; i += 1) { const key = [line[i - 1], line[i]].map(String).sort().join(' '); if (!lines.delete(key)) lines.set(key, [line[i - 1], line[i]]); }
    }
  }
  out[id] = rings([...lines.values()]).map((ring) => { const half = ring.length >> 1; return [...simplify(ring.slice(0, half + 1), .12).slice(0, -1), ...simplify(ring.slice(half), .12)].map((p) => p.map((n) => Number(n.toFixed(4)))); });
}
writeFileSync(new URL('../assets/regions-map/outlines.json', import.meta.url), JSON.stringify(out));
console.log(Object.entries(out).map(([id, list]) => `${id}: ${list.map((r) => r.length).join('+')} точок`).join('\n'));
