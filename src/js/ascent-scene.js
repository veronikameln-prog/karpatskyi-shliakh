// 3D-підйом (three.js): справжній рельєф і стежка в кольорах маркування, що світиться слідом за прокруткою.
// Головна — Говерла з data/relief/home.* (scripts/make-relief.mjs), сторінки маршрутів — climb-<id>.* (scripts/make-climbs.mjs).
// Ліс, будиночки, прапори й водоспад умовні.
// Модуль вантажиться окремо (import() у ascent.js), тож текст і меню його не чекають.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';
import { MARKS, UNMARKED } from './marks.js';

// Для Говерли на головній; маршрут приносить свої значення в climb-<id>.json
let UNIT = 15; // метрів в одиниці сцени
const LIFT = 1.4; // у стільки разів збільшено висоту — про це сказано в підписі
let BASE = 1263; // м, висота старту (Заросляк): у сцені це нуль
let TREELINE = 1480; // м, верхня межа лісу

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

// Псевдовипадкові числа зі сталим зерном: гора однакова при кожному відкритті
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const hash = (x, z) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}

let ground; // сітка висот: { size, reach, heights } — reach і heights в одиницях сцени

let lakes = []; // { y, shore: [[x, z], …], box }

async function loadGround(file, step) {
  const [home, buffer] = await Promise.all([`${file}.json`, `${file}.bin`].map(async (name, i) => {
    const res = await fetch(`data/relief/${name}`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return i ? res.arrayBuffer() : res.json();
  }));
  if (home.unit) [UNIT, BASE, TREELINE] = [home.unit, home.base, home.treeline];
  const source = new Int16Array(buffer);
  const size = (home.size - 1) / step + 1;
  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i += 1) heights[i] = ((source[Math.floor(i / size) * step * home.size + (i % size) * step] - BASE) / UNIT) * LIFT;
  ground = { size, reach: (home.reach * 1000) / UNIT, heights };
  lakes = (home.water || []).map(digLake);
  return home;
}

/** Відстань від точки до берега; всередині озера — від'ємна. */
function shoreDistance({ shore }, x, z) {
  let near = Infinity;
  let inside = false;
  shore.forEach(([ax, az], i) => {
    const [bx, bz] = shore[(i + 1) % shore.length];
    const k = clamp01(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1));
    near = Math.min(near, Math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k));
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside ? -near : near;
}

/** Дно й берег озера вирівнюємо: вода лежить просто на рельєфі й має справжній обрис, а не сходинки сітки. */
function digLake({ level, shore: points }) {
  const { size, heights } = ground;
  const shore = points.map(([east, north]) => [(east * 1000) / UNIT, (north * -1000) / UNIT]);
  const y = ((level - BASE) / UNIT) * LIFT;
  const middle = [0, 1].map((axis) => shore.reduce((sum, p) => sum + p[axis], 0) / shore.length);
  const radius = Math.max(...shore.map(([x, z]) => Math.hypot(x - middle[0], z - middle[1])));
  const cell = Math.max(...middle.map((value) => {
    const i = Math.floor(((Math.sign(value) * Math.sqrt(Math.abs(value) / ground.reach) + 1) / 2) * (size - 1));
    return nodeAt(i + 1) - nodeAt(i);
  }));
  const lake = { y: y + 0.15, shore, middle, radius };
  for (let i = 0; i < heights.length; i += 1) {
    const [x, z] = [nodeAt(i % size), nodeAt(Math.floor(i / size))];
    if (Math.hypot(x - middle[0], z - middle[1]) > radius + cell * 3) continue;
    if (shoreDistance(lake, x, z) < cell * 2.2) heights[i] = y;
  }
  return lake;
}
const lakeAt = (x, z, margin) => lakes.find((lake) => Math.hypot(x - lake.middle[0], z - lake.middle[1]) < lake.radius + margin && shoreDistance(lake, x, z) < margin);

// Вузли сітки густі біля гори й рідкі вдалині (так само у make-relief.mjs)
const nodeAt = (i) => {
  const u = (i / (ground.size - 1)) * 2 - 1;
  return Math.sign(u) * u * u * ground.reach;
};

/** Висота поверхні саме такою, якою її намальовано: по трикутниках сітки. */
function heightAt(x, z) {
  const { size, reach, heights } = ground;
  const cell = (value) => {
    const u = Math.sign(value) * Math.sqrt(Math.min(1, Math.abs(value) / reach));
    const i = Math.min(size - 2, Math.max(0, Math.floor(((u + 1) / 2) * (size - 1))));
    return [i, clamp01((value - nodeAt(i)) / (nodeAt(i + 1) - nodeAt(i)))];
  };
  const [col, fx] = cell(x);
  const [row, fz] = cell(z);
  const at = (c, r) => heights[r * size + c];
  if (fx + fz <= 1) return at(col, row) + (at(col + 1, row) - at(col, row)) * fx + (at(col, row + 1) - at(col, row)) * fz;
  const far = at(col + 1, row + 1);
  return far + (at(col, row + 1) - far) * (1 - fx) + (at(col + 1, row) - far) * (1 - fz);
}
const metres = (y) => (y * UNIT) / LIFT + BASE;
/** Висота → пояс на шкалі Говерли (ліс до 1480 м): на Боржаві полонини починаються нижче, але вершини там трав'янисті. */
const belt = (f) => (f < TREELINE ? (f * 1480) / TREELINE : Math.min(1480 + f - TREELINE, Math.max(1800, f)));

/** Напрямок погляду вздовж маршруту (одиничні вектори): уперед стежкою, а біля озера, де вона йде по колу, — на воду. */
function headings(trail, count, lakeFrom, lake) {
  const last = trail.length - 1;
  const ahead = Math.round(Math.max(0.1, 60 / trail.at(-1).far) * last);
  let before = new THREE.Vector2(1, 0);
  const raw = Array.from({ length: count }, (_, i) => {
    const at = Math.round((i / (count - 1)) * last);
    const goal = lake && at / last > lakeFrom - 0.06 ? { x: lake.middle[0], z: lake.middle[1] } : trail[Math.min(last, at + ahead)];
    const way = new THREE.Vector2(goal.x - trail[at].x, goal.z - trail[at].z);
    if (way.length() > 8) before = way.normalize();
    return before;
  });
  const reach = Math.max(4, Math.round(count * 0.05));
  return raw.map((_, i) => raw.slice(Math.max(0, i - reach), i + reach + 1).reduce((sum, v) => sum.add(v), new THREE.Vector2()).normalize());
}

/** Місце камери, поки стежка обходить озеро: стоїть над берегом, куди прийшла стежка, де схил найнижчий. */
function lakeView({ middle: [cx, cz], radius, y }, arrival) {
  const back = Math.atan2(arrival.z - cz, arrival.x - cx);
  const views = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9].map((turn) => {
    const point = new THREE.Vector3(cx + Math.cos(back + turn) * (radius + 36), y + 22, cz + Math.sin(back + turn) * (radius + 36));
    for (let k = 0.4; k <= 1; k += 0.05) point.y = Math.max(point.y, y + (heightAt(lerp(cx, point.x, k), lerp(cz, point.z, k)) + 4 - y) / k);
    return point;
  });
  return views.reduce((best, view) => (view.y < best.y - 2 ? view : best));
}

/** Точки камери: позаду й вище мандрівника, обличчям до вершини (або за напрямком ways); рельєф не затуляє стежку. */
function cameraPath(trail, count, ways, orbit) {
  const summit = trail.at(-1);
  const shoreView = orbit && lakeView(orbit.lake, trail[Math.round(orbit.from * (trail.length - 1))]);
  const raw = Array.from({ length: count }, (_, i) => {
    const climb = i / (count - 1);
    const here = trail[Math.round(climb * (trail.length - 1))];
    const back = ways ? Math.atan2(-ways[i].y, -ways[i].x) : Math.atan2(trail[0].z - summit.z, trail[0].x - summit.x);
    const angle = back + lerp(-0.45, 0.35, climb);
    const distance = lerp(50, 34, climb);
    const point = new THREE.Vector3(here.x + Math.cos(angle) * distance, here.y + lerp(12, 11, climb), here.z + Math.sin(angle) * distance);
    for (let k = 0.15; k <= 1; k += 0.05) {
      const clear = heightAt(lerp(here.x, point.x, k), lerp(here.z, point.z, k)) + 5 * k;
      point.y = Math.max(point.y, here.y + (clear - here.y) / k);
    }
    if (orbit) point.lerp(shoreView, smooth(orbit.from - 0.12, orbit.from, climb));
    return point;
  });
  // Згладжуємо, щоб камера не смикалася на кожному горбку
  return raw.map((_, i) => {
    const near = raw.slice(Math.max(0, i - 5), i + 6);
    return near.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(near.length);
  });
}

// Кольори повітря: день — світанок над туманом, ніч — місяць
const MOODS = {
  day: { top: ['#3f7186', '#2f6fa3'], low: ['#e9c9a4', '#f3dcbc'], sun: '#ffd9a0', light: 2.6, sky: '#cfe3ea', ground: '#51624a', ambient: 1.6, stars: 0 },
  night: { top: ['#07111d', '#0a1830'], low: ['#24423f', '#33506a'], sun: '#a9c8ff', light: 1.05, sky: '#6f8fb0', ground: '#14231c', ambient: 0.75, stars: 1 },
};

function terrain(rocky) {
  const { size, heights } = ground;
  const geometry = new THREE.PlaneGeometry(2, 2, size - 1, size - 1).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) position.setXYZ(i, nodeAt(i % size), heights[i], nodeAt(Math.floor(i / size)));
  geometry.computeVertexNormals();

  // Приблизні висотні пояси Карпат, м
  const bands = [[400, '#7f9a55'], [800, '#4f7a48'], [1100, '#2c5a3c'], [1480, '#33633f'], [1600, '#6f8a4c'], [1750, '#a3a65c'], [1950, '#b0a873'], [2061, '#a9a698']]
    .map(([at, color]) => [at, new THREE.Color(color)]);
  const rock = new THREE.Color('#8f9089');
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const f = Math.min(2061, Math.max(400, belt(metres(position.getY(i))) + (noise(x * 0.16, z * 0.16) - 0.5) * 130));
    const next = Math.max(1, bands.findIndex(([at]) => at >= f));
    const [from, a] = bands[next - 1];
    const [to, b] = bands[next];
    color.lerpColors(a, b, (f - from) / (to - from));
    // Стрімкі схили — голий камінь
    color.lerp(rock, smooth(0.3, 0.55, 1 - geometry.attributes.normal.getY(i)) * smooth(1450, 1750, f));
    if (rocky) color.lerp(rock, smooth(1500, 1640, f) * (0.35 + noise(x * 0.5, z * 0.5) * 0.65)); // кам'яні розсипи Горган
    color.multiplyScalar(0.88 + hash(x, z) * 0.24);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

/** Ліс: смереки, а де росте бук (beech — його частка), ще й круглі крони. trail — ліс уздовж стежки, без нього — довкола гори. */
function forest(count, keepClear, { trail, beech = 0 } = {}) {
  const shapes = [new THREE.ConeGeometry(0.62, 1, 6).translate(0, 0.5, 0), new THREE.IcosahedronGeometry(0.62, 0).translate(0, 0.45, 0)];
  const kinds = shapes.slice(0, beech ? 2 : 1).map((shape) => {
    const trees = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial({ flatShading: true }), count);
    trees.count = 0;
    return trees;
  });
  // Зайняті клітинки 1×1: перевірка швидка й на довгому траверсі
  const busy = new Set();
  const cellOf = (x, z) => Math.round(x) * 10000 + Math.round(z);
  keepClear.forEach(([p, gap]) => {
    for (let dx = -gap; dx <= gap; dx += 1) for (let dz = -gap; dz <= gap; dz += 1) if (dx * dx + dz * dz < gap * gap) busy.add(cellOf(p.x + dx, p.z + dz));
  });
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let placed = 0;
  for (let tries = 0; placed < count && tries < count * 14; tries += 1) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * (trail ? 120 : 190);
    const near = trail ? trail[Math.floor(random() * trail.length)] : { x: 0, z: 0 };
    const x = near.x + Math.cos(a) * r;
    const z = near.z + Math.sin(a) * r;
    const y = heightAt(x, z);
    // Межа лісу на Говерлі — близько 1500–1600 м
    const f = belt(metres(y));
    const density = 1 - smooth(1470, 1620, f) * 0.95 - smooth(1620, 1700, f);
    if (random() > density || busy.has(cellOf(x, z)) || lakeAt(x, z, 0.8)) continue;
    const size = (1.7 + random() * 1.9) * (1 - smooth(1350, 1700, f) * 0.5);
    matrix.makeScale(size * 0.62, size, size * 0.62).setPosition(x, y - 0.25, z);
    const round = beech && random() < beech * (1 - smooth(1250, 1450, f) * 0.6);
    const trees = kinds[round ? 1 : 0];
    trees.setMatrixAt(trees.count, matrix);
    trees.setColorAt(trees.count, round ? color.setHSL(0.25 + random() * 0.06, 0.38, 0.2 + random() * 0.12) : color.setHSL(0.37 + random() * 0.05, 0.36, 0.13 + random() * 0.1));
    trees.count += 1;
    placed += 1;
  }
  return kinds;
}

/** Озера: рівна вода з відблиском сонця. */
function water() {
  const material = new THREE.MeshPhongMaterial({ specular: '#b9a27c', shininess: 60 });
  const surfaces = lakes.map(({ y, shore }) => {
    const shape = new THREE.Shape(shore.map(([x, z]) => new THREE.Vector2(x, -z)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), material);
    mesh.position.y = y;
    return mesh;
  });
  return { material, surfaces };
}

/** Обсерваторія «Білий слон» на Попі Івані: кам'яні стіни й кругла вежа. */
function observatory(top) {
  const group = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: '#b5ab97', flatShading: true });
  const dark = new THREE.MeshBasicMaterial({ color: '#2b2a28' });
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  add(new THREE.BoxGeometry(4.4, 2.2, 1.8), stone, 0, 0.7, 0);
  add(new THREE.BoxGeometry(1.8, 1.6, 2.6), stone, -1.6, 0.4, 1.6);
  add(new THREE.CylinderGeometry(1.05, 1.15, 3.6, 14), stone, 2.6, 1.3, 0);
  for (let i = 0; i < 4; i += 1) for (const side of [-0.91, 0.91]) add(new THREE.BoxGeometry(0.34, 0.6, 0.04), dark, -1.6 + i * 0.85, 1, side);
  group.position.set(top.x - 3.4, heightAt(top.x - 3.4, top.z - 1.8), top.z - 1.8);
  return group;
}

/** Умовний каскад: дві сходинки води між каменями, обличчям до стежки. */
function waterfall(end, from) {
  const group = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = '#9fc6d2';
  context.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 90; i += 1) {
    context.fillStyle = `rgba(255,255,255,${0.25 + random() * 0.6})`;
    context.fillRect(random() * 64, random() * 128, 1 + random() * 3, 12 + random() * 40);
  }
  const flow = new THREE.CanvasTexture(canvas);
  flow.wrapT = THREE.RepeatWrapping;
  flow.colorSpace = THREE.SRGBColorSpace;
  const wet = new THREE.MeshBasicMaterial({ map: flow, side: THREE.DoubleSide });
  const stone = new THREE.MeshLambertMaterial({ color: '#6d6f68', flatShading: true });
  const fall = (width, height, x, y, z) => {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, height), wet);
    sheet.position.set(x, y + height / 2, z);
    sheet.rotation.x = -0.12;
    group.add(sheet);
    // Уступ із брил, а не рівна стіна
    for (let i = 0; i < 9; i += 1) {
      const block = new THREE.Mesh(new THREE.DodecahedronGeometry(height * (0.5 + random() * 0.15)), stone);
      block.position.set(x + (i - 4) * 0.95, y + height * (0.42 + random() * 0.1), z - height * 0.62 - random() * 0.3);
      group.add(block);
    }
  };
  fall(3, 2.6, 0, -0.4, 0);
  fall(2.2, 2.4, 0.3, 2.2, -2.2);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#4f8a92', specular: '#b9a27c' }));
  pool.position.set(0, 0.35, 1.6);
  group.add(pool);
  for (let i = 0; i < 16; i += 1) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4 + random() * 0.7), stone);
    const side = i % 2 ? 1 : -1;
    rock.position.set(side * (1.9 + random() * 1.6), random() * 0.6 + (i < 8 ? 0 : 1.6), i < 8 ? random() * 3 : -1.5 - random() * 2);
    group.add(rock);
  }
  group.rotation.y = Math.atan2(from.x - end.x, from.z - end.z);
  group.position.copy(end).add(new THREE.Vector3(end.x - from.x, 0, end.z - from.z).setLength(5));
  group.position.y = heightAt(group.position.x, group.position.z);
  group.scale.setScalar(1.6);
  return { group, flow, wet };
}

/** Кілька умовних будинків: «Заросляк» або село на початку й у кінці маршруту. */
function village(start) {
  const group = new THREE.Group();
  const wall = new THREE.BoxGeometry(2, 1.3, 1.5);
  const roof = new THREE.ConeGeometry(1.75, 1.5, 4).rotateY(Math.PI / 4);
  const light = new THREE.PlaneGeometry(0.42, 0.46);
  const walls = new THREE.MeshLambertMaterial({ color: '#d9c7a4' });
  const roofs = new THREE.MeshLambertMaterial({ color: '#5b3f33', flatShading: true });
  const windows = new THREE.MeshBasicMaterial({ color: '#ffcf7a', side: THREE.DoubleSide });
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + random() * 0.5;
    const r = 3.5 + random() * 3;
    const house = new THREE.Group();
    house.position.set(start.x + Math.cos(a) * r, 0, start.z + Math.sin(a) * r);
    house.position.y = heightAt(house.position.x, house.position.z) + 0.45;
    house.rotation.y = random() * Math.PI;
    const top = new THREE.Mesh(roof, roofs);
    top.position.y = 1.35;
    top.scale.z = 0.8;
    house.add(new THREE.Mesh(wall, walls), top);
    for (const [x, side] of [[-0.5, 1], [0.5, 1], [-0.5, -1], [0.5, -1]]) {
      const pane = new THREE.Mesh(light, windows);
      pane.position.set(x, 0.05, 0.77 * side);
      house.add(pane);
    }
    group.add(house);
  }
  return group;
}

function softDot(stops) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([at, alpha]) => gradient.addColorStop(at, `rgba(255,255,255,${alpha})`));
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function sky() {
  return new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 dir; void main() { dir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 low; uniform vec3 glow; uniform vec3 sun; varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        vec3 c = mix(low, top, smoothstep(-0.02, 0.5, d.y));
        float s = max(dot(d, sun), 0.0);
        c += glow * (pow(s, 6.0) * 0.22 + smoothstep(0.9988, 0.9993, s) * 0.9);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}

/** Створює сцену. render(climb, intro, time): climb — частка підйому, intro — 0…1, наближення від загального плану до стежки. */
export async function createScene(canvas, { small, route }) {
  const home = await loadGround(route ? `climb-${route}` : 'home', small ? 2 : 1);
  const stops = home.stops || [{ at: 1, kind: 'peak' }];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#ffffff', 45, 340);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 1500);

  // Крок не довший за півтори одиниці: інакше лінія на довгому траверсі різала б схили
  const length = home.trail.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - home.trail[i - 1][0], p[1] - home.trail[i - 1][1]) : 0), 0) * (1000 / UNIT);
  const LAST = Math.max(319, Math.ceil(length / 1.5));
  const samples = Array.from({ length: LAST + 1 }, (_, i) => {
    const at = (i / LAST) * (home.trail.length - 1);
    const k = Math.min(home.trail.length - 2, Math.floor(at));
    const [x, z] = [0, 1].map((axis) => (lerp(home.trail[k][axis], home.trail[k + 1][axis], at - k) * (axis ? -1000 : 1000)) / UNIT);
    const shore = lakeAt(x, z, 1.5);
    return new THREE.Vector3(x, Math.max(heightAt(x, z), shore ? shore.y + 0.1 : -Infinity) + 0.45, z);
  });
  const sampleAt = (climb) => samples[Math.round(climb * LAST)];
  const goal = stops.find((stop) => stop.goal) || stops[0];
  const count = Math.max(80, Math.round(length / 6));
  const lake = goal.kind === 'lake' && lakes.reduce((best, item) => (!best || item.radius > best.radius ? item : best), null);
  samples.at(-1).far = length;
  const ways = route ? headings(samples, count, goal.at, lake) : null;
  const cameraSamples = cameraPath(samples, count, ways, lake && { lake, from: goal.at });
  // Точка на ламаній: climb 0…1 → position
  const along = (points, climb, target) => {
    const at = clamp01(climb) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(at));
    return target.lerpVectors(points[i], points[i + 1], at - i);
  };
  scene.add(terrain(home.rocky));
  const clear = [...samples.filter((_, i) => i % 2 === 0).map((p) => [p, 3]), ...cameraSamples.map((p) => [p, 5])];
  const falls = goal.kind === 'waterfall' ? waterfall(samples.at(-1), samples.at(-14)) : null;
  if (falls) {
    scene.add(falls.group);
    for (let k = 0; k <= 1; k += 0.1) clear.push([new THREE.Vector3().lerpVectors(falls.group.position, cameraSamples.at(-1), k), 7 - k * 3]);
  }
  const trees = Math.min(15000, 9000 + (route ? length * 5 : 0));
  scene.add(...forest(Math.round(small ? trees / 3 : trees), clear, route ? { trail: samples, beech: home.beech } : {}));
  scene.add(village(samples[0]));
  stops.filter((stop) => stop.kind === 'village').forEach(() => scene.add(village(samples.at(-1))));
  const { material: waterMaterial, surfaces } = water();
  if (surfaces.length) scene.add(...surfaces);
  stops.filter((stop) => stop.name === 'Піп Іван').forEach((stop) => scene.add(observatory(sampleAt(stop.at))));

  // Стежка: тьмяна попереду, світиться там, де вже пройдено
  const curve = new THREE.CatmullRomCurve3(samples);
  curve.arcLengthDivisions = LAST * 3;
  const TUBE = Math.max(900, LAST * 2);
  const tube = (radius, material) => new THREE.Mesh(new THREE.TubeGeometry(curve, TUBE, radius, 5), material);
  scene.add(tube(0.09, new THREE.MeshBasicMaterial({ color: '#d9ffe2', transparent: true, opacity: 0.5 })));
  // Колір — як маркування: на Говерлу стежка зелена
  const walked = tube(0.18, new THREE.MeshBasicMaterial({ color: route ? '#ffffff' : '#4dff88', vertexColors: Boolean(route), fog: false }));
  scene.add(walked);
  const glow = softDot([[0, 1], [0.12, 0.9], [0.3, 0.3], [1, 0]]);
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ffd28a', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(marker);

  // Прапор на кожній вершині
  const cloth = stops.filter((stop) => stop.kind === 'peak').map((stop) => sampleAt(stop.at)).flatMap((top) => ['#2f6fd0', '#ffd23f'].map((color, i) => {
    if (!i) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.4), new THREE.MeshLambertMaterial({ color: '#e8e8e4' }));
      pole.position.copy(top).y += 2;
      scene.add(pole);
    }
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.62, 8, 1), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    strip.position.set(top.x + 1.03, top.y + 3.8 - i * 0.62, top.z);
    strip.userData.x = Float32Array.from({ length: strip.geometry.attributes.position.count }, (_, v) => strip.geometry.attributes.position.getX(v));
    return strip;
  }));
  if (cloth.length) scene.add(...cloth);

  const puff = softDot([[0, 0.55], [0.45, 0.28], [1, 0]]);
  const clouds = Array.from({ length: small ? 16 : 38 }, () => {
    const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    const width = 50 + random() * 60;
    cloud.scale.set(width, width * 0.3, 1);
    cloud.userData = { a: random() * Math.PI * 2, r: 210 + random() * 230, y: 6 + random() * 34, speed: 0.004 + random() * 0.007 };
    scene.add(cloud);
    return cloud;
  });

  const dots = (count, place, material) => {
    const array = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) array.set(place(), i * 3);
    const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(array, 3)), material);
    points.frustumCulled = false;
    scene.add(points);
    return points;
  };
  const stars = dots(700, () => {
    const a = random() * Math.PI * 2;
    const y = 0.08 + random() * 0.9;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r * 650, y * 650, Math.sin(a) * r * 650];
  }, new THREE.PointsMaterial({ color: '#dfe9ff', size: 1.7, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
  const motes = dots(small ? 160 : 420, () => [(random() - 0.5) * 70, (random() - 0.5) * 44, (random() - 0.5) * 70],
    new THREE.PointsMaterial({ map: glow, color: '#ffffff', size: 0.34, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));

  const dome = sky();
  scene.add(dome);
  const hemisphere = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.position.set(-0.45, 0.4, 0.8).normalize();
  dome.material.uniforms.sun.value.copy(sun.position);
  scene.add(hemisphere, sun);

  let mood;
  const colors = {};
  function setNight(night) {
    mood = night ? MOODS.night : MOODS.day;
    ['top', 'low'].forEach((key) => { colors[key] = mood[key].map((value) => new THREE.Color(value)); });
    hemisphere.color.set(mood.sky);
    hemisphere.groundColor.set(mood.ground);
    hemisphere.intensity = mood.ambient;
    sun.color.set(mood.sun);
    sun.intensity = mood.light;
    dome.material.uniforms.glow.value.set(mood.sun);
    stars.material.opacity = mood.stars;
    stars.visible = mood.stars > 0;
    waterMaterial.color.set(night ? '#1f4a6b' : '#3f93b5');
    falls?.wet.color.set(night ? '#6f8ba6' : '#ffffff');
    clouds.forEach((cloud) => cloud.material.color.set(night ? '#5d7d92' : '#fff3e2'));
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = width < height ? 62 : 48;
    // Текст ліворуч (на телефоні — внизу), тому гору зсуваємо в протилежний бік
    const wide = width >= 1024;
    camera.setViewOffset(width, height, wide ? -width * 0.15 : 0, wide ? 0 : height * 0.12, width, height);
    camera.updateProjectionMatrix();
  }

  const position = new THREE.Vector3();
  const look = new THREE.Vector3();
  const here = new THREE.Vector3();
  const lakeCenter = lake && new THREE.Vector3(lake.middle[0], lake.y, lake.middle[1]);
  const summit = sampleAt(goal.at);
  // Загальний план: уся гора від початку стежки до вершини
  const back = Math.atan2(samples[0].z - summit.z, samples[0].x - summit.x) - 0.35;
  const from = new THREE.Vector3(summit.x + Math.cos(back) * 262, 74, summit.z + Math.sin(back) * 262);
  const overview = new THREE.Vector3().lerpVectors(samples[0], summit, 0.6).setY(34);
  if (route) {
    // Стаємо там, звідки мету найменше затуляють сусідні хребти
    const away = Math.min(380, Math.max(150, samples[0].distanceTo(summit) * 1.35));
    const views = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8].map((turn) => {
      const point = new THREE.Vector3(summit.x + Math.cos(back + turn) * away, 0, summit.z + Math.sin(back + turn) * away);
      for (let k = 0.1; k <= 1; k += 0.05) point.y = Math.max(point.y, summit.y + (heightAt(lerp(summit.x, point.x, k), lerp(summit.z, point.z, k)) + 8 * k - summit.y) / k);
      return point;
    });
    from.copy(views.reduce((best, view) => (view.y < best.y - 6 ? view : best)));
    from.y = Math.max(from.y, goal.kind === 'peak' ? summit.y * 0.95 : summit.y + away * 0.3, 25);
    overview.lerpVectors(samples[0], summit, away < 380 ? 0.6 : 0.85).y = lerp(samples[0].y, summit.y, 0.46);
  }

  function render(climb, intro, time) {
    along(samples, climb, here);
    along(cameraSamples, climb, position);
    if (route) {
      const at = clamp01(climb) * (count - 1);
      const i = Math.min(count - 2, Math.floor(at));
      const ahead = 13 * (1 - smooth(0.93, 1, climb));
      look.set(here.x + lerp(ways[i].x, ways[i + 1].x, at - i) * ahead, here.y + ahead * 0.3, here.z + lerp(ways[i].y, ways[i + 1].y, at - i) * ahead);
      if (lake) look.lerp(lakeCenter, smooth(goal.at - 0.12, goal.at, climb));
      if (falls) falls.flow.offset.y = time * 0.6;
    } else {
      look.copy(here).lerp(summit, lerp(0.14, 0.1, climb));
      look.y += lerp(5, 0, climb);
    }
    const k = smooth(0, 1, intro);
    camera.position.lerpVectors(from, position, k);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 4) + Math.sin(time * 0.4) * 0.25;
    look.lerpVectors(overview, look, k);
    camera.lookAt(look);

    // Стежка рахує індекси порціями по кільцю труби (5 граней × 6 індексів)
    walked.geometry.setDrawRange(0, Math.round(walkedShare(climb) * TUBE) * 30);
    marker.position.copy(here).y += 0.3;
    marker.scale.setScalar(4.4 + Math.sin(time * 2.4) * 0.6);

    scene.fog.color.lerpColors(colors.low[0], colors.low[1], climb);
    scene.fog.near = lerp(70, 130, climb) + (1 - k) * 90;
    scene.fog.far = lerp(620, 920, climb) + (1 - k) * 100;
    dome.material.uniforms.low.value.copy(scene.fog.color);
    dome.material.uniforms.top.value.lerpColors(colors.top[0], colors.top[1], climb);
    dome.position.copy(camera.position);
    stars.position.copy(camera.position);
    motes.position.copy(camera.position);
    motes.rotation.y = time * 0.02;
    motes.position.y += Math.sin(time * 0.15) * 3;

    clouds.forEach((cloud) => {
      const { a, r, y, speed } = cloud.userData;
      // На довгому маршруті хмари супроводжують камеру, на Говерлі стоять довкола гори
      cloud.position.set((route ? camera.position.x : 0) + Math.cos(a + time * speed) * r, y, (route ? camera.position.z : 0) + Math.sin(a + time * speed) * r);
    });
    cloth.forEach((strip) => {
      const points = strip.geometry.attributes.position;
      strip.userData.x.forEach((x, v) => points.setZ(v, Math.sin(x * 3 - time * 5) * 0.16 * (x + 1)));
      points.needsUpdate = true;
    });
    renderer.render(scene, camera);
  }

  // TubeGeometry ділить криву за довжиною з урахуванням підйому, а climb — за відстанню на карті
  const lengths = curve.getLengths(LAST);
  function walkedShare(climb) {
    const at = clamp01(climb) * LAST;
    const i = Math.min(LAST - 1, Math.floor(at));
    return lerp(lengths[i], lengths[i + 1], at - i) / lengths[LAST];
  }
  if (route) {
    // Кожне кільце труби (6 точок) фарбуємо в колір маркування на цьому відрізку
    const paint = new Float32Array(walked.geometry.attributes.position.count * 3);
    const color = new THREE.Color();
    for (let ring = 0, i = 0; ring <= TUBE; ring += 1) {
      while (i < LAST && lengths[i] / lengths[LAST] < ring / TUBE) i += 1;
      const [, mark] = home.marks.findLast(([share]) => share <= i / LAST);
      color.set((MARKS[mark] || UNMARKED)[0]);
      for (let k = 0; k < 6; k += 1) color.toArray(paint, (ring * 6 + k) * 3);
    }
    walked.geometry.setAttribute('color', new THREE.BufferAttribute(paint, 3));
  }

  return { render, resize, setNight };
}
