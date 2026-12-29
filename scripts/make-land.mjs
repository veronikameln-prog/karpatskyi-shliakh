// Місцевість довкола 3D-підйомів: data/relief/land-<назва>.json — де ліс, полонина, каміння й хати та що є біля стежки.
// Запуск вручну, після make-climbs.mjs: node scripts/make-land.mjs [назва …] (без назв — головна, усі маршрути й місця)
// Покрив — ESA WorldCover 2021 (© ESA WorldCover project, CC BY 4.0, супутник, 10 м), решта — © учасники OpenStreetMap, ODbL.
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { climbs } from './climb-list.mjs';
import { overpass } from './osm-trails.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const KM_LAT = 111.32;
const CELLS = 256; // клітинок покриву вздовж сторони
const round = (n) => Number(n.toFixed(3));

// ---------- ESA WorldCover: GeoTIFF 3°×3°, плитки 1024×1024 (deflate); читаємо лише потрібні ----------
const PIXELS = 12000; // на градус
const bytes = async (url, from, length) => {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal: AbortSignal.timeout(30_000) });
  if (res.status !== 206) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
const images = new Map();
function image(west) {
  const url = `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N48E${String(west).padStart(3, '0')}_Map.tif`;
  if (!images.has(west)) {
    images.set(west, bytes(url, 0, 65536).then((head) => {
      const at = head.readUInt32LE(4);
      const tags = new Map();
      for (let i = 0; i < head.readUInt16LE(at); i += 1) tags.set(head.readUInt16LE(at + 2 + i * 12), head.readUInt32LE(at + 10 + i * 12));
      if (tags.get(259) !== 8 || tags.get(322) !== 1024) throw new Error('WorldCover: неочікуваний формат');
      const list = (tag, i) => head.readUInt32LE(tags.get(tag) + i * 4);
      const cache = new Map();
      return (col, row) => {
        const i = row * Math.ceil(tags.get(256) / 1024) + col;
        if (!cache.has(i)) cache.set(i, bytes(url, list(324, i), list(325, i)).then((part) => inflateSync(part)));
        return cache.get(i);
      };
    }));
  }
  return images.get(west);
}
async function landClass(lat, lng) {
  const west = Math.floor(lng / 3) * 3;
  const x = Math.floor((lng - west) * PIXELS);
  const y = Math.floor((51 - lat) * PIXELS);
  if (y < 0 || y >= 36000) return 0;
  const tile = await (await image(west))(x >> 10, y >> 10);
  return tile[(y & 1023) * 1024 + (x & 1023)];
}
// Класи WorldCover → 1 ліс, 2 кущі (жереп), 3 каміння, 4 забудова, 0 луки
const KIND = { 10: 1, 20: 2, 60: 3, 100: 3, 50: 4 };

// ---------- OpenStreetMap: що трапляється дорогою ----------
const kindOf = ({ information, tourism, amenity, natural, waterway, historic, man_made: made }) => {
  if (/guidepost/.test(information)) return 'guidepost';
  if (/map|board/.test(information)) return 'board';
  if (/alpine_hut|wilderness_hut/.test(tourism)) return 'hut';
  if (amenity === 'shelter') return 'shelter';
  if (tourism === 'camp_site') return 'camp';
  if (tourism === 'viewpoint') return 'viewpoint';
  if (natural === 'spring') return 'spring';
  if (waterway === 'waterfall') return 'waterfall';
  if (historic === 'wayside_cross' || made === 'cross') return 'cross';
  if (/memorial|monument/.test(historic)) return 'memorial';
  return null;
};
// Як близько до стежки (км) має бути річ і як далеко одна від одної — такі самі
const NEAR = { guidepost: [0.12, 0.1], board: [0.12, 0.3], hut: [0.5, 0.2], shelter: [0.35, 0.2], camp: [0.2, 0.8], viewpoint: [0.2, 0.3], spring: [0.2, 0.25], waterfall: [0.5, 0.2], cross: [0.15, 0.3], memorial: [0.15, 0.3] };

async function makeLand(name, trail, [lat, lng]) {
  const kmLng = KM_LAT * Math.cos((lat * Math.PI) / 180);
  const flat = (p) => [(p.lon - lng) * kmLng, (p.lat - lat) * KM_LAT];
  const away = ([x, y]) => Math.min(...trail.map(([a, b]) => Math.hypot(a - x, b - y)));
  const half = round(Math.max(...trail.flat().map(Math.abs)) + 3);

  // У клітинці переважає той клас, що трапився найчастіше серед 9 проб
  let cover = '';
  for (let row = 0; row < CELLS; row += 1) {
    for (let col = 0; col < CELLS; col += 1) {
      const votes = [0, 0, 0, 0, 0];
      for (let k = 0; k < 9; k += 1) {
        const east = ((col + ((k % 3) + 0.5) / 3) / CELLS) * 2 * half - half;
        const north = half - ((row + (Math.floor(k / 3) + 0.5) / 3) / CELLS) * 2 * half;
        votes[KIND[await landClass(lat + north / KM_LAT, lng + east / kmLng)] || 0] += 1;
      }
      cover += votes.indexOf(Math.max(...votes));
    }
  }

  const xs = trail.map((p) => p[0]);
  const ys = trail.map((p) => p[1]);
  const box = (pad) => [lat + (Math.min(...ys) - pad) / KM_LAT, lng + (Math.min(...xs) - pad) / kmLng, lat + (Math.max(...ys) + pad) / KM_LAT, lng + (Math.max(...xs) + pad) / kmLng].map((n) => n.toFixed(4)).join(',');
  const [close, wide] = [box(0.6), box(3)];
  const found = await overpass(`[out:json][timeout:50];(nwr["information"~"guidepost|map|board"](${close});nwr["tourism"~"alpine_hut|wilderness_hut|viewpoint|camp_site"](${close});nwr["amenity"="shelter"](${close});node["natural"="spring"](${close});nwr["waterway"="waterfall"](${close});nwr["historic"~"memorial|monument|wayside_cross"](${close});node["man_made"="cross"](${close});node["natural"="peak"]["name"](${wide}););out tags center;way["waterway"~"^(stream|river)$"](${close});out tags geom;`);

  const things = [];
  const peaks = [];
  const streams = [];
  for (const e of found) {
    if (e.geometry) {
      const line = e.geometry.map(flat);
      if (Math.min(...line.map(away)) > 0.6) continue;
      // Точки не частіше ніж що 40 м
      const kept = [line[0]];
      for (const p of line.slice(1)) if (p === line.at(-1) || Math.hypot(p[0] - kept.at(-1)[0], p[1] - kept.at(-1)[1]) > 0.04) kept.push(p);
      if (kept.length > 1) streams.push({ wide: e.tags.waterway === 'river' || undefined, line: kept.map((p) => p.map(round)) });
      continue;
    }
    const at = flat(e.center || e);
    const label = { name: e.tags.name?.replace('Жид-Магура', 'Магура-Жиде'), en: e.tags['name:en'] };
    if (e.tags.natural === 'peak') peaks.push({ ...label, ele: Math.round(Number.parseFloat(e.tags.ele)) || undefined, at: at.map(round), far: away(at) });
    else {
      const kind = kindOf(e.tags);
      if (kind) things.push({ kind, ...(kind === 'camp' ? {} : label), at: at.map(round), far: away(at) });
    }
  }
  const sparse = (list, near, gap) => list.sort((a, b) => a.far - b.far).reduce((kept, item) => {
    if (item.far < near(item) && !kept.some((k) => k.kind === item.kind && Math.hypot(k.at[0] - item.at[0], k.at[1] - item.at[1]) < gap(item))) kept.push(item);
    return kept;
  }, []).map(({ far, ...item }) => item);
  const land = {
    half, cells: CELLS, cover,
    things: sparse(things, (t) => NEAR[t.kind][0], (t) => NEAR[t.kind][1]).slice(0, 60),
    peaks: sparse(peaks, () => 3, () => 0.5).sort((a, b) => (b.ele || 0) - (a.ele || 0)).slice(0, 24),
    streams,
  };
  writeFileSync(join(root, `data/relief/land-${name}.json`), `${JSON.stringify(land)}\n`);
  const share = (kind) => `${Math.round(([...cover].filter((c) => c === String(kind)).length / cover.length) * 100)}%`;
  const count = {};
  land.things.forEach((t) => { count[t.kind] = (count[t.kind] || 0) + 1; });
  console.log(`✓ ${name}: ліс ${share(1)}, кущі ${share(2)}, каміння ${share(3)}, забудова ${share(4)}; ${JSON.stringify(count)}, вершин ${land.peaks.length}, струмків ${streams.length}`);
}

const only = process.argv.slice(2);
const wanted = (name) => !only.length || only.includes(name);
if (wanted('home')) {
  // Центр сцени — той самий, що в make-relief.mjs: середина між кінцями зеленої стежки
  const [relation] = await overpass('[out:json][timeout:40];relation(10330801);out geom;');
  const line = relation.members.filter((m) => m.type === 'way').flatMap((m) => m.geometry);
  await makeLand('home', read('data/relief/home.json').trail, [(line[0].lat + line.at(-1).lat) / 2, (line[0].lon + line.at(-1).lon) / 2]);
}
for (const { id } of climbs) {
  if (!wanted(id)) continue;
  const line = read(`data/relief/${id}.json`).parts.flatMap((part) => part.line);
  const middle = (axis) => (Math.min(...line.map((p) => p[axis])) + Math.max(...line.map((p) => p[axis]))) / 2;
  await makeLand(id, read(`data/relief/climb-${id}.json`).trail, [middle(0), middle(1)]);
}
