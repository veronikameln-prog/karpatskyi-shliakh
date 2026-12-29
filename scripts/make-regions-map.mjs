// Дані 3D-карти регіонів: node scripts/make-regions-map.mjs [назва …]. Потрібен ffmpeg.
// Висоти: Terrain Tiles (Mapzen / AWS Open Data). Знімки: EOxCloudless 2016, EOX IT Services GmbH
// (Contains modified Copernicus Sentinel data 2016), CC BY 4.0. Вода: © учасники OpenStreetMap, ODbL.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { elevation } from './terrain-tiles.mjs';
import { overpass } from './osm-trails.mjs';

const dir = fileURLToPath(new URL('../assets/regions-map/', import.meta.url));
// Центри й розміри взято зі справжніх меж масивів (make-regions-outlines.mjs).
// Центр, скільки кілометрів від нього до краю круга, збільшення плиток висот
const PLACES = {
  all: [48.605, 23.9, 102, 9],
  chornohora: [48.127, 24.514, 21, 11],
  svydovets: [48.167, 24.082, 28, 11],
  borzhava: [48.493, 23.296, 27, 11],
  beskydy: [49.03, 23.461, 35, 11],
  gorgany: [48.55, 24.016, 48, 10],
};
const SIZE = 512;
/** Висоти з кроком 2 м, записані різницями з сусідами й стиснуті gzip: удвічі менше за сирі. Розпаковує regions-map-worker.js. */
function pack(heights) {
  const at = (row, col) => (row < 0 || col < 0 ? 0 : Math.round(heights[row * SIZE + col] / 2));
  const steps = Int16Array.from(heights, (_, i) => {
    const row = Math.floor(i / SIZE);
    const col = i % SIZE;
    return at(row, col) - at(row, col - 1) - at(row - 1, col) + at(row - 1, col - 1);
  });
  return gzipSync(Buffer.from(steps.buffer), { level: 9 });
}
const only = process.argv.slice(2);
const file = `${dir}map.json`;
const meta = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
for (const [id, [lat, lng, half, zoom]] of Object.entries(PLACES)) {
  if (only.length && !only.includes(id)) continue;
  const reach = half * (id === 'all' ? 1.02 : 1.3); // запас за краєм круга, щоб перехід був без шва
  const kmLng = 111.32 * Math.cos((PLACES.all[0] * Math.PI) / 180);
  const heights = new Int16Array(SIZE * SIZE);
  let low = 9999;
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const [east, south] = [(col / (SIZE - 1) * 2 - 1) * reach, (row / (SIZE - 1) * 2 - 1) * reach];
      const h = Math.round(await elevation(zoom, lat - south / 111.32, lng + east / kmLng));
      heights[row * SIZE + col] = h;
      if (Math.hypot(east, south) < half) low = Math.min(low, h);
    }
  }
  writeFileSync(`${dir}map-${id}.bin`, pack(heights));
  const [s, n, w, e] = [lat - reach / 111.32, lat + reach / 111.32, lng - reach / kmLng, lng + reach / kmLng];
  const res = await fetch(`https://tiles.maps.eox.at/wms?service=WMS&request=GetMap&version=1.1.1&layers=s2cloudless&styles=&srs=EPSG:4326&bbox=${w},${s},${e},${n}&width=2048&height=2048&format=image/png`);
  if (!res.ok || !res.headers.get('content-type').includes('image')) throw new Error(`${id}: знімок HTTP ${res.status}`);
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', '-', '-vf', 'format=gbrp,eq=gamma=1.75:contrast=1.18:saturation=1.35,colorbalance=rs=.06:bs=-.1:rm=.05:bm=-.07', '-compression_level', '6', '-quality', '58', `${dir}map-${id}.webp`], { input: Buffer.from(await res.arrayBuffer()) });
  if (ff.status) throw new Error(String(ff.stderr));
  const box = [s, w, n, e].map((v) => v.toFixed(4)).join(',');
  const found = await overpass(id === 'all'
    ? `[out:json][timeout:50];way["waterway"="river"]["name"~"^(Тиса|Прут|Стрий|Дністер|Свіча|Лімниця|Тересва|Теребля|Ріка|Латориця|Опір|Бистриця|Черемош|Чорний Черемош|Чорна Тиса|Біла Тиса|Боржава|Ломниця)$"](${box});out geom;`
    : `[out:json][timeout:50];(way["natural"="water"]["name"](${box});relation["natural"="water"]["name"](${box});way["waterway"="river"]["name"](${box}););out geom;`);
  // Точка → частка картинки (0…1); зайві точки викидаємо
  const uv = (p) => [((p.lon - w) / (e - w)).toFixed(4), ((n - p.lat) / (n - s)).toFixed(4)].map(Number);
  const thin = (line) => line.filter((p, i) => !i || i === line.length - 1 || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > 0.0006);
  const lakes = [];
  const rivers = [];
  for (const item of found) {
    const lines = item.members ? item.members.filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry) : [item.geometry];
    lines.forEach((line) => {
      // Берег великої річки часто йде незамкненими шматками: це лінія, а не озеро
      const closed = line[0].lat === line.at(-1).lat && line[0].lon === line.at(-1).lon;
      const into = !item.tags?.waterway && closed ? lakes : rivers;
      const points = thin(line.map(uv));
      if (points.length > 1) into.push(points.flat());
    });
  }
  meta[id] = { lat, lng, half, reach, low, lakes, rivers };
  writeFileSync(file, JSON.stringify(meta));
  console.log(id, 'низ', low, 'верх', heights.reduce((a, b) => Math.max(a, b)), 'озер', lakes.length, 'річок', rivers.length);
}
