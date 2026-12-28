// Готує справжній рельєф для 3D-моделей: сторінки маршрутів (data/relief/<id>.bin, <id>.json зі стежкою, index.json)
// і Говерла на головній (home.bin + home.json).
// Запуск вручну, лише коли додано маршрут або змінено його координати: node scripts/make-relief.mjs
// Висоти — Terrain Tiles (Mapzen / AWS Open Data, https://registry.opendata.aws/terrain-tiles/), формат Terrarium.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTrail, overpass } from './osm-trails.mjs';
import { elevation } from './terrain-tiles.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 200; // точок уздовж сторони
const KM_LAT = 111.32;

/** Головна: Говерла з околицями й зелена стежка із Заросляка (OpenStreetMap, відношення 10330801, © учасники OSM, ODbL). */
async function makeHome() {
  const [relation] = await overpass('[out:json][timeout:40];relation(10330801);out geom;');
  const line = relation.members.filter((m) => m.type === 'way').flatMap((m) => m.geometry.map((p) => [p.lat, p.lon]));
  const [a, b] = [line[0], line.at(-1)];
  const [lat, lng] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const kmLng = KM_LAT * Math.cos((lat * Math.PI) / 180);
  const km = line.map((p) => [(p[1] - lng) * kmLng, (p[0] - lat) * KM_LAT]); // на схід і на північ від центра
  const lengths = [0];
  for (let i = 1; i < km.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(km[i][0] - km[i - 1][0], km[i][1] - km[i - 1][1]));
  const total = lengths.at(-1);
  // Рівні відрізки: частка стежки = частка довжини
  const along = (share) => {
    const at = total * share;
    const i = Math.min(km.length - 1, Math.max(1, lengths.findIndex((l) => l >= at)));
    const f = (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    return km[i].map((value, axis) => km[i - 1][axis] + (value - km[i - 1][axis]) * f);
  };
  const steps = (count) => Array.from({ length: count }, (_, i) => along(i / (count - 1)));
  const height = ([east, north], zoom) => elevation(zoom, lat + north / KM_LAT, lng + east / kmLng);

  // Сітка густа біля гори й рідка вдалині: відстань від центра = u² · reach
  const size = 361;
  const reach = 14; // км
  const spread = (i) => { const u = (i / (size - 1)) * 2 - 1; return Math.sign(u) * u * u * reach; };
  const heights = new Int16Array(size * size);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const [east, north] = [spread(col), -spread(row)];
      heights[row * size + col] = Math.round(await height([east, north], Math.max(Math.abs(east), Math.abs(north)) < 3 ? 13 : 11));
    }
  }
  const profile = [];
  for (const point of steps(25)) profile.push(Math.round(await height(point, 14)));
  profile[24] = 2061; // дані висот згладжують саму вершину (виходить 2045 м)
  const trail = steps(127).map((point) => point.map((value) => Number(value.toFixed(4))));
  writeFileSync(join(root, 'data/relief/home.bin'), Buffer.from(heights.buffer));
  writeFileSync(join(root, 'data/relief/home.json'), `${JSON.stringify({ size, reach, lengthKm: Number(total.toFixed(2)), profile, trail })}\n`);
  console.log(`✓ головна: стежка ${total.toFixed(2)} км, висоти ${profile.join(' ')}`);
}

const { routes } = JSON.parse(readFileSync(join(root, 'data/data.json'), 'utf8'));
mkdirSync(join(root, 'data/relief'), { recursive: true });
await makeHome();
const index = {};
for (const route of routes.filter((r) => r.coords)) {
  const trail = await findTrail(route);
  const points = [route.coords.start, route.coords.peak, ...trail.parts.flatMap((part) => part.line)];
  const middle = (axis) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2;
  const [lat, lng] = [middle(0), middle(1)];
  const kmLng = KM_LAT * Math.cos((lat * Math.PI) / 180);
  const reach = Math.max(...points.map((p) => Math.max(Math.abs(p[0] - lat) * KM_LAT, Math.abs(p[1] - lng) * kmLng)));
  const half = Math.max(3, reach * 1.1 + 0.8); // км від центра до краю
  const zoom = half > 7 ? 12 : 13;
  const heights = new Int16Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const north = half - (row / (SIZE - 1)) * 2 * half;
      const east = (col / (SIZE - 1)) * 2 * half - half;
      heights[row * SIZE + col] = Math.round(await elevation(zoom, lat + north / KM_LAT, lng + east / kmLng));
    }
  }
  writeFileSync(join(root, `data/relief/${route.id}.bin`), Buffer.from(heights.buffer));
  writeFileSync(join(root, `data/relief/${route.id}.json`), `${JSON.stringify(trail)}\n`);
  index[route.id] = { size: SIZE, half: Number(half.toFixed(3)), lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)), coords: route.coords };
  const near = await elevation(zoom, ...route.coords.peak);
  console.log(`✓ ${route.id}: ${(half * 2).toFixed(1)} км, у точці «${route.coords.peakName}» ${Math.round(near)} м (у каталозі ${route.peakM}), найвище на моделі ${heights.reduce((a, b) => Math.max(a, b))} м, стежка ${trail.km} км (у каталозі ${route.distanceKm})`);
}
writeFileSync(join(root, 'data/relief/index.json'), `${JSON.stringify(index, null, 2)}\n`);
