// Готує 3D-підйоми для сторінок маршрутів: data/relief/climb-<id>.bin (висоти) і climb-<id>.json (стежка, зупинки, озера).
// Запуск вручну, після make-relief.mjs, якщо додано маршрут або змінено стежку: node scripts/make-climbs.mjs [id …]
// Для місць із places.json (id «place-…») make-relief.mjs не потрібен: стежку знайдемо тут.
// Стежки беруться з data/relief/<id>.json, висоти — Terrain Tiles, озера — OpenStreetMap (© учасники OSM, ODbL).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { climbs } from './climb-list.mjs';
import { findTrail, overpass } from './osm-trails.mjs';
import { elevation } from './terrain-tiles.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const KM_LAT = 111.32;
const SIZE = 361; // вузлів уздовж сторони
const POINTS = 320; // точок стежки

// Вершини на хребті, які варто назвати дорогою: назва, висота, координати
const PEAKS = {
  'chornohora-traverse': [['Петрос', 2020, [48.172, 24.4215]], ['Туркул', 1933, [48.1235, 24.5305]], ['Піп Іван', 2028, [48.047, 24.6275]]],
  'borzhava-traverse': [['Великий Верх', 1598, [48.6476, 23.2296]], ['Ґимба', 1491, [48.6327, 23.2682]]],
};
// Мета маршруту — не вершина
const GOALS = { synevyr: 'lake', kamianka: 'waterfall' };
const ENDS = { khomiak: { kind: 'peak', altitude: 1542 }, gereshaska: { kind: 'lake' } };
// Частка бука серед дерев (приблизно); решта — смерека
const BEECH = { borzhava: 0.8, beskydy: 0.45, svydovets: 0.2 };
// Де закінчується ліс, м (приблизно): на Боржаві полонини починаються значно нижче
const TREELINE = { chornohora: 1500, gorgany: 1520, svydovets: 1420, borzhava: 1150, beskydy: 1230 };

// На малих вершинах кам'яні розсипи починаються нижче, ніж загалом у Горганах
const TREELINE_AT = { khomiak: 1390, 'place-maricheika': 1560 }; // озеро Марічейка лежить у лісі

const round = (n, digits = 4) => Number(n.toFixed(digits));

/** Берег великого озера в OSM складено з кількох ліній у довільному порядку й напрямку — з'єднуємо їх кінцями. */
function joinShore(ways) {
  const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
  const rest = ways.slice(1);
  const ring = [...ways[0]];
  while (rest.length && !same(ring[0], ring.at(-1))) {
    const i = rest.findIndex((way) => same(way[0], ring.at(-1)) || same(way.at(-1), ring.at(-1)));
    if (i < 0) break;
    const [way] = rest.splice(i, 1);
    ring.push(...(same(way[0], ring.at(-1)) ? way : [...way].reverse()).slice(1));
  }
  return ring;
}

/** Озера й ставки (не річки) у прямокутнику: зовнішні контури. */
async function lakes([south, west, north, east]) {
  const area = [south, west, north, east].map((n) => n.toFixed(4)).join(',');
  const found = await overpass(`[out:json][timeout:50];(way["natural"="water"](${area});relation["natural"="water"](${area}););out geom;`);
  return found
    .filter(({ tags }) => !/river|stream|canal/.test(tags.water || ''))
    .map((e) => (e.type === 'way' ? e.geometry : joinShore(e.members.filter((m) => m.role === 'outer').map((m) => m.geometry))))
    .filter((line) => line?.length > 3)
    .map((line) => line.map((p) => [p.lat, p.lon]));
}

const only = process.argv.slice(2);
for (const route of climbs) {
  if (only.length && !only.includes(route.id)) continue;
  const trailFile = join(root, `data/relief/${route.id}.json`);
  if (!existsSync(trailFile)) writeFileSync(trailFile, `${JSON.stringify(await findTrail(route))}\n`);
  const { km: length, oneWay, parts } = JSON.parse(readFileSync(trailFile, 'utf8'));
  const line = parts.flatMap((part, i) => part.line.slice(i ? 1 : 0));
  const middle = (axis) => (Math.min(...line.map((p) => p[axis])) + Math.max(...line.map((p) => p[axis]))) / 2;
  const [lat, lng] = [middle(0), middle(1)];
  const kmLng = KM_LAT * Math.cos((lat * Math.PI) / 180);
  const flat = (p) => [(p[1] - lng) * kmLng, (p[0] - lat) * KM_LAT]; // км на схід і на північ від центра
  const height = ([east, north], zoom) => elevation(zoom, lat + north / KM_LAT, lng + east / kmLng);

  // Стежка рівними відрізками й колір маркування на кожному
  const km = line.map(flat);
  const marks = parts.flatMap((part, i) => part.line.slice(i ? 1 : 0).map(() => part.mark));
  const lengths = [0];
  for (let i = 1; i < km.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(km[i][0] - km[i - 1][0], km[i][1] - km[i - 1][1]));
  const total = lengths.at(-1);
  const trail = [];
  const colors = [];
  for (let n = 0; n < POINTS; n += 1) {
    const at = (total * n) / (POINTS - 1);
    const i = Math.max(1, lengths.findIndex((l) => l >= at - 1e-9));
    const f = (at - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
    trail.push(km[i].map((value, axis) => km[i - 1][axis] + (value - km[i - 1][axis]) * f));
    colors.push(marks[i]);
  }

  // Довгий траверс показуємо дрібніше: метрів в одиниці сцени — за коренем із розміру (Говерла на головній — 15)
  const extent = Math.max(...trail.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
  const unit = round(Math.max(13, 15 * Math.sqrt(extent / 1.33)), 1);
  const reach = round(unit * 0.933, 2);
  const zoom = extent < 6 ? 13 : 12;
  const spread = (i) => { const u = (i / (SIZE - 1)) * 2 - 1; return Math.sign(u) * u * u * reach; };
  const heights = new Int16Array(SIZE * SIZE);
  for (let row = 0; row < SIZE; row += 1) {
    for (let col = 0; col < SIZE; col += 1) {
      const [east, north] = [spread(col), -spread(row)];
      heights[row * SIZE + col] = Math.round(await height([east, north], Math.max(Math.abs(east), Math.abs(north)) < extent + 1.5 ? zoom : 11));
    }
  }

  const nearest = (point) => {
    const [x, y] = flat(point);
    const away = trail.map(([a, b]) => Math.hypot(a - x, b - y));
    const closest = Math.min(...away);
    return away.findIndex((d) => d <= closest + 0.03); // стежка може повернутися сюди ще раз — беремо перший прихід
  };
  const profile = [];
  for (const point of trail) profile.push(Math.round(await height(point, zoom)));
  const stops = [
    ...(PEAKS[route.id] || []).map(([name, altitude, at]) => ({ name, altitude, at: nearest(at), kind: 'peak' })),
    { name: route.coords.peakName, altitude: route.peakM ?? profile.at(-1), at: route.coords.end ? nearest(route.coords.peak) : POINTS - 1, kind: route.kind || GOALS[route.id] || 'peak', goal: true },
  ].sort((a, b) => a.at - b.at);
  if (route.id === 'synevyr') stops[0].at = nearest([48.6165143, 23.6862473]); // вихід до берега, далі стежка обходить озеро
  if (route.coords.end) stops.push({ name: route.coords.endName, altitude: profile.at(-1), at: POINTS - 1, kind: 'village', ...ENDS[route.id] });
  // Дані висот згладжують гострі вершини — біля вершини плавно підводимо до справжньої висоти
  for (const { at, altitude, kind } of stops.filter((s) => s.kind === 'peak')) {
    const gap = altitude - profile[at];
    for (let i = Math.max(0, at - 6); i <= Math.min(POINTS - 1, at + 6); i += 1) profile[i] = Math.round(profile[i] + gap * (1 - Math.abs(i - at) / 7));
  }

  const pad = 1.2; // км довкола стежки
  const box = [0, 1].map((axis) => [Math.min(...line.map((p) => p[axis])), Math.max(...line.map((p) => p[axis]))]);
  const water = [];
  for (const shore of await lakes([box[0][0] - pad / KM_LAT, box[1][0] - pad / kmLng, box[0][1] + pad / KM_LAT, box[1][1] + pad / kmLng])) {
    const outline = shore.map(flat);
    const area = Math.abs(outline.reduce((sum, [x, y], i) => { const [a, b] = outline[(i + 1) % outline.length]; return sum + x * b - a * y; }, 0)) / 2;
    // Менші за 0,25 га на моделі не видно; озеро, до якого йдемо, лишаємо завжди
    const goal = flat(route.coords.peak);
    if (area < 0.0025 && !(route.kind === 'lake' && outline.some(([x, y]) => Math.hypot(x - goal[0], y - goal[1]) < 0.12))) continue;
    const levels = [];
    for (const point of outline) levels.push(await height(point, zoom));
    levels.sort((a, b) => a - b);
    water.push({ level: Math.round(levels[Math.floor(levels.length / 4)]), shore: outline.filter((_, i) => i % Math.ceil(outline.length / 60) === 0).map((p) => p.map((n) => round(n))) });
  }

  const meta = {
    size: SIZE, reach, unit, base: profile[0], treeline: TREELINE_AT[route.id] || TREELINE[route.region], beech: BEECH[route.region], rocky: route.region === 'gorgany' && route.id !== 'synevyr' ? true : undefined, lengthKm: length, oneWay,
    stops: stops.map(({ at, ...stop }) => ({ ...stop, at: round(at / (POINTS - 1), 3) })),
    marks: colors.reduce((list, mark, i) => (i && mark === colors[i - 1] ? list : [...list, [round(i / (POINTS - 1), 3), mark]]), []),
    water, profile, trail: trail.map((p) => p.map((n) => round(n))),
  };
  writeFileSync(join(root, `data/relief/climb-${route.id}.bin`), Buffer.from(heights.buffer));
  writeFileSync(join(root, `data/relief/climb-${route.id}.json`), `${JSON.stringify(meta)}\n`);
  console.log(`✓ ${route.id}: ${length} км, одиниця ${unit} м, старт ${meta.base} м, озер ${water.length} (${water.map((w) => w.level)}), зупинки ${meta.stops.map((s) => `${s.name} ${s.altitude} @${s.at}`).join(', ')}`);
}
