// Стежки маршрутів з OpenStreetMap (© учасники OSM, ODbL): найзручніший шлях через задані точки.
// Марковані туристичні стежки мають перевагу перед немаркованими, а ті — перед дорогами.
const KM_LAT = 111.32;
export const distanceKm = (a, b) => Math.hypot((a[0] - b[0]) * KM_LAT, (a[1] - b[1]) * KM_LAT * Math.cos((a[0] * Math.PI) / 180));

// traverse — похід закінчується в іншому селі, тож назад іти не треба.
// Проміжні точки з описів маршрутів; без них найкоротший шлях обминув би вершини й озеро
const VIA = {
  hoverla: { beforePeak: [[48.1689271, 24.5078101]] }, // зеленою стежкою, а не крутішою синьою
  'chornohora-traverse': { beforePeak: [[48.172, 24.4215]], afterPeak: [[48.1235, 24.5305], [48.047, 24.6275]], traverse: true }, // Петрос, Туркул, Піп Іван
  'svydovets-traverse': { traverse: true },
  'borzhava-traverse': { beforePeak: [[48.6476, 23.2296]], afterPeak: [[48.6327, 23.2682]], traverse: true }, // Великий Верх, Ґимба
  // Кругом озера: берегом і назад до входу
  synevyr: { replacePeak: [[48.6165143, 23.6862473], [48.6177083, 23.6853098], [48.6178497, 23.6799272], [48.6164971, 23.6818066], [48.6165143, 23.6862473]] },
};

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

export async function overpass(query) {
  for (let attempt = 1; ; attempt += 1) {
    // Сервер спільний і часом відмовляє або обриває з'єднання — чекаємо й пробуємо ще раз
    const res = await fetch(SERVERS[(attempt - 1) % SERVERS.length], {
      method: 'POST',
      headers: { 'User-Agent': 'make-relief/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(60_000),
    }).catch((error) => ({ ok: false, status: error.message }));
    if (res.ok) return (await res.json()).elements;
    if (attempt === 8) throw new Error(`Overpass: ${res.status}`);
    await new Promise((resolve) => { setTimeout(resolve, 4000 * attempt); });
  }
}

const COLORS = ['red', 'blue', 'green', 'yellow', 'orange', 'purple', 'black'];
/** Колір маркування: osmc:symbol «тло:фон:знак», інакше тег colour. */
function markColor({ tags }) {
  const sign = (tags['osmc:symbol'] || '').split(':').slice(2).join(' ') || tags.colour || '';
  return COLORS.find((color) => sign.includes(color)) || COLORS.find((color) => (tags.colour || '').includes(color));
}

function buildGraph(elements) {
  const colors = new Map();
  for (const relation of elements.filter((e) => e.type === 'relation')) {
    const color = markColor(relation);
    for (const member of relation.members) {
      if (member.type !== 'way') continue;
      if (!colors.has(member.ref)) colors.set(member.ref, new Set());
      if (color) colors.get(member.ref).add(color);
    }
  }
  const nodes = new Map(); // id → { at: [широта, довгота], links: [{ to, km, cost, colors }] }
  for (const way of elements.filter((e) => e.type === 'way' && e.geometry)) {
    const kind = way.tags.highway;
    const weight = colors.has(way.id) ? 1 : /path|footway|steps/.test(kind) ? 1.5 : kind === 'track' ? 1.8 : 2.6;
    way.nodes.forEach((id, i) => {
      if (!nodes.has(id)) nodes.set(id, { at: [way.geometry[i].lat, way.geometry[i].lon], links: [] });
      if (!i) return;
      const before = way.nodes[i - 1];
      const km = distanceKm(nodes.get(before).at, nodes.get(id).at);
      const link = { km, cost: km * weight, colors: colors.get(way.id) || new Set() };
      nodes.get(id).links.push({ to: before, ...link });
      nodes.get(before).links.push({ to: id, ...link });
    });
  }
  return nodes;
}

function nearest(nodes, point) {
  let best;
  let min = Infinity;
  for (const [id, { at }] of nodes) {
    const km = distanceKm(point, at);
    if (km < min) [best, min] = [id, km];
  }
  if (min > 0.35) throw new Error(`Поруч із ${point} немає стежки (${min.toFixed(2)} км)`);
  return best;
}

/** Дейкстра з простою купою. */
function shortest(nodes, from, to) {
  const cost = new Map([[from, 0]]);
  const previous = new Map();
  const heap = [[0, from]];
  const swap = (a, b) => { [heap[a], heap[b]] = [heap[b], heap[a]]; };
  while (heap.length) {
    const [spent, id] = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let child = 2 * i + 1;
        if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child += 1;
        if (child >= heap.length || heap[i][0] <= heap[child][0]) break;
        swap(i, child);
        i = child;
      }
    }
    if (id === to) break;
    if (spent > cost.get(id)) continue;
    for (const link of nodes.get(id).links) {
      const total = spent + link.cost;
      if (total >= (cost.get(link.to) ?? Infinity)) continue;
      cost.set(link.to, total);
      previous.set(link.to, { from: id, link });
      heap.push([total, link.to]);
      for (let i = heap.length - 1; i && heap[(i - 1) >> 1][0] > heap[i][0]; i = (i - 1) >> 1) swap(i, (i - 1) >> 1);
    }
  }
  const steps = [];
  for (let id = to; id !== from;) {
    const step = previous.get(id);
    if (!step) throw new Error('Стежки не з’єднані');
    steps.push({ ...step.link, to: id });
    id = step.from;
  }
  return steps.reverse();
}

/** Прибирає точки, що відхиляються від прямої менш ніж на 8 м (Дуглас — Пекер). */
function simplify(points) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  const flat = (p) => [(p[1] - a[1]) * KM_LAT * Math.cos((a[0] * Math.PI) / 180), (p[0] - a[0]) * KM_LAT];
  const [bx, by] = flat(b);
  const length = bx * bx + by * by;
  let far = 0;
  let split = 0;
  points.forEach((p, i) => {
    const [x, y] = flat(p);
    const k = length ? Math.min(1, Math.max(0, (x * bx + y * by) / length)) : 0;
    const off = Math.hypot(x - bx * k, y - by * k);
    if (off > far) [far, split] = [off, i];
  });
  if (far < 0.008) return [a, b];
  return [...simplify(points.slice(0, split + 1)).slice(0, -1), ...simplify(points.slice(split))];
}

/** Стежка маршруту: { km, oneWay, parts: [{ mark, km, line: [[широта, довгота], …] }] }; mark — колір маркування або null. */
export async function findTrail({ id, coords }) {
  const via = VIA[id] || {};
  const points = [coords.start, ...(via.beforePeak || []), ...(via.replacePeak || [coords.peak]), ...(via.afterPeak || []), ...(coords.end ? [coords.end] : [])];
  const box = [0, 1].map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]);
  const area = [box[0][0] - 0.035, box[1][0] - 0.05, box[0][1] + 0.035, box[1][1] + 0.05].map((n) => n.toFixed(4)).join(',');
  const nodes = buildGraph(await overpass(`[out:json][timeout:50];way["highway"~"^(path|footway|track|steps|unclassified|residential|service|tertiary|secondary|living_street)$"](${area});out geom;relation["route"="hiking"](${area});out body;`));
  const stops = points.map((point) => nearest(nodes, point));
  const steps = stops.slice(1).flatMap((stop, i) => shortest(nodes, stops[i], stop));

  // Де маркувань кілька, беремо те, яке на маршруті трапляється найдовше
  const total = {};
  steps.forEach((step) => step.colors.forEach((color) => { total[color] = (total[color] || 0) + step.km; }));
  const parts = [];
  let at = nodes.get(stops[0]).at;
  for (const step of steps) {
    const mark = [...step.colors].sort((a, b) => total[b] - total[a])[0] || null;
    if (!parts.length || parts.at(-1).mark !== mark) parts.push({ mark, km: 0, line: [at] });
    at = nodes.get(step.to).at;
    parts.at(-1).km += step.km;
    parts.at(-1).line.push(at);
  }
  const km = steps.reduce((sum, step) => sum + step.km, 0);
  return {
    km: Number(km.toFixed(1)),
    oneWay: !via.traverse,
    parts: parts.map((part) => ({ mark: part.mark, km: Number(part.km.toFixed(2)), line: simplify(part.line).map((p) => p.map((n) => Number(n.toFixed(5)))) })),
  };
}
