// 3D-підйом (three.js): справжній рельєф і стежка в кольорах маркування, що світиться слідом за прокруткою.
// Головна — Говерла з data/relief/home.* (scripts/make-relief.mjs), сторінки маршрутів — climb-<id>.* (scripts/make-climbs.mjs).
// Ліс, будиночки, прапори й водоспад умовні.
// Модуль вантажиться окремо (import() у ascent.js), тож текст і меню його не чекають.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';
import { MARKS, UNMARKED } from './marks.js';
import { landmark, label, sheep } from './landmarks.js';
import { lang, ready, t } from './i18n.js';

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

let land = null; // покрив і орієнтири з land-<назва>.json (scripts/make-land.mjs)
let lakes = []; // { y, shore: [[x, z], …], box }

/** Між великими кроками побудови віддаємо хід сторінці: гортання й меню не чекають на 3D. */
const breathe = () => new Promise((done) => { setTimeout(done, 0); });
/** Те саме всередині довгого циклу: пауза, лише коли крок триває вже понад 12 мс. */
let busySince = 0;
async function breatheIfLong() {
  if (performance.now() - busySince < 12) return;
  await breathe();
  busySince = performance.now();
}

async function loadGround(file, size) {
  const [home, buffer] = await Promise.all([`${file}.json`, `${file}.bin`].map(async (name, i) => {
    const res = await fetch(`data/relief/${name}`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return i ? res.arrayBuffer() : res.json();
  }));
  if (home.unit) [UNIT, BASE, TREELINE] = [home.unit, home.base, home.treeline];
  const source = new Int16Array(buffer);
  await breathe();
  const heights = refine(source, home.size, size).map((h) => ((h - BASE) / UNIT) * LIFT);
  ground = { size, reach: (home.reach * 1000) / UNIT, heights };
  await breathe();
  lakes = (home.water || []).map(digLake);
  return home;
}

/** Густіша сітка висот: плавна крива Катмулла — Рома між вимірами, спершу вздовж рядків, потім уздовж стовпців. */
function refine(source, from, to) {
  if (from === to) return Float32Array.from(source);
  const stretch = (read, lines) => {
    const out = new Float32Array(lines * to);
    for (let n = 0; n < to; n += 1) {
      const at = (n / (to - 1)) * (from - 1);
      const i = Math.min(from - 2, Math.floor(at));
      const k = at - i;
      const weights = [((2 - k) * k - 1) * k * 0.5, ((3 * k - 5) * k * k + 2) * 0.5, ((4 - 3 * k) * k + 1) * k * 0.5, (k - 1) * k * k * 0.5];
      for (let line = 0; line < lines; line += 1) {
        let sum = 0;
        for (let w = 0; w < 4; w += 1) sum += weights[w] * read(line, Math.min(from - 1, Math.max(0, i - 1 + w)));
        out[line * to + n] = sum;
      }
    }
    return out;
  };
  const rows = stretch((row, col) => source[row * from + col], from);
  const columns = stretch((col, row) => rows[row * to + col], to);
  return columns.map((_, i) => columns[(i % to) * to + Math.floor(i / to)]);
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
  const off = Math.min(36, 13 + radius); // до малого озера підходимо ближче, інакше його майже не видно
  // До малого озера стежка часто спускається зі схилу: дивимося з будь-якого боку, звідки видно не згори
  const turns = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, ...(off < 36 ? [1.3, -1.3, 1.7, -1.7, 2.2, -2.2, 2.7, -2.7] : [])];
  const views = turns.map((turn) => {
    const point = new THREE.Vector3(cx + Math.cos(back + turn) * (radius + off), y + off * 0.6, cz + Math.sin(back + turn) * (radius + off));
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
    // Де озеро — кінець стежки, стаємо раніше: згладжування нижче бере сусідні точки й відтягнуло б камеру назад на схил
    const arrive = orbit && Math.min(orbit.from, 0.93);
    if (orbit) point.lerp(shoreView, smooth(arrive - 0.12, arrive, climb));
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
  day: { top: ['#4f8fb4', '#2f6fa3'], low: ['#f4d6b0', '#f3dcbc'], sun: '#ffdcaa', light: 3.1, sky: '#d3e6ee', ground: '#4c5c46', ambient: 1.7, stars: 0 },
  night: { top: ['#0a1a33', '#0c1f42'], low: ['#3a5878', '#4a6a90'], sun: '#b9d0ff', light: 1.9, sky: '#86a6cc', ground: '#1c2c2a', ambient: 1.25, stars: 1 },
};

// Дрібна фактура землі рахується для кожного пікселя: плями трави, горбки й каміння на стрімкому — без видимих граней сітки
const DETAIL = `
  varying vec3 vGround;
  uniform sampler2D noiseMap;
  float grain(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return texture2D(noiseMap, (i + f + 0.5) / 256.0).r;
  }
  // Здалеку дрібне зерно згасає, інакше воно мерехтіло б
  float bumps(vec2 p, float px) {
    return grain(p * 0.45) * 0.55 + mix(0.5, grain(p * 0.95 + 17.0), 1.0 - smoothstep(0.35, 0.9, px)) * 0.6 + mix(0.5, grain(p * 1.9), 1.0 - smoothstep(0.2, 0.6, px)) * 0.5 + mix(0.5, grain(p * 7.0), 1.0 - smoothstep(0.03, 0.14, px)) * 0.09;
  }`;
function groundMaterial() {
  // Випадкові числа — у готовій текстурі: одне читання замість чотирьох обчислень на кожну пробу
  const noiseMap = new THREE.DataTexture(Uint8Array.from({ length: 256 * 256 * 4 }, () => random() * 256), 256, 256);
  noiseMap.wrapS = noiseMap.wrapT = THREE.RepeatWrapping;
  noiseMap.minFilter = noiseMap.magFilter = THREE.LinearFilter;
  noiseMap.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noiseMap = { value: noiseMap };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DETAIL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float px = length(fwidth(vGround));
        float patches = grain(vGround.xz * 0.16);
        float blades = bumps(vGround.xz + 40.0, px) / 1.74;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.06, 0.78), smoothstep(0.4, 0.8, patches) * 0.6);
        diffuseColor.rgb *= 0.56 + blades * 0.88;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float e = max(0.06, px);
        float h0 = bumps(vGround.xz, px);
        vec3 slope = vec3(bumps(vGround.xz + vec2(e, 0.0), px) - h0, 0.0, bumps(vGround.xz + vec2(0.0, e), px) - h0) / e;
        normal = normalize(normal - mat3(viewMatrix) * slope * 0.55 * (1.0 - smoothstep(0.3, 1.2, px)));`);
  };
  return material;
}

/** Що росте в точці: '0' луки, '1' ліс, '2' кущі, '3' каміння, '4' забудова; за межами карти покриву — undefined. */
function coverAt(x, z) {
  if (!land) return undefined;
  const side = (value) => Math.floor(((value * UNIT) / 1000 / land.half + 1) * 0.5 * land.cells);
  const [col, row] = [side(x), side(z)];
  return col < 0 || row < 0 || col >= land.cells || row >= land.cells ? undefined : land.cover[row * land.cells + col];
}
/** Частка лісу довкола точки (0…1), щоб узлісся було м'яким. */
function woodAt(x, z) {
  const step = ((land.half * 1000) / UNIT / land.cells) * 1.1;
  let sum = 0;
  for (const [dx, dz] of [[0, 0], [step, step], [-step, step], [step, -step], [-step, -step]]) sum += coverAt(x + dx, z + dz) === '1' ? 0.2 : 0;
  return sum;
}

async function terrain(rocky) {
  const { size, heights } = ground;
  const geometry = new THREE.PlaneGeometry(2, 2, size - 1, size - 1).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) position.setXYZ(i, nodeAt(i % size), heights[i], nodeAt(Math.floor(i / size)));
  await breathe();
  geometry.computeVertexNormals();

  // Приблизні висотні пояси Карпат, м
  const bands = [[400, '#7f9a55'], [800, '#4f7a48'], [1100, '#2c5a3c'], [1480, '#33633f'], [1600, '#6f8a4c'], [1750, '#a3a65c'], [1950, '#b0a873'], [2061, '#a9a698']]
    .map(([at, color]) => [at, new THREE.Color(color)]);
  // Трава на полонині й підлісок: де що — каже супутникова карта
  const meadows = [[400, '#7d9a4e'], [1000, '#7f974b'], [1480, '#93a052'], [1750, '#a8a65e'], [1950, '#b0a873'], [2061, '#a9a698']].map(([at, value]) => [at, new THREE.Color(value)]);
  const undergrowth = new THREE.Color('#2b4d33');
  const mountainPine = new THREE.Color('#4a6438');
  const meadow = new THREE.Color();
  const rock = new THREE.Color('#8f9089');
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    if (i % size === 0) await breatheIfLong();
    const x = position.getX(i);
    const z = position.getZ(i);
    const f = Math.min(2061, Math.max(400, belt(metres(position.getY(i))) + (noise(x * 0.16, z * 0.16) - 0.5) * 130));
    const next = Math.max(1, bands.findIndex(([at]) => at >= f));
    const [from, a] = bands[next - 1];
    const [to, b] = bands[next];
    color.lerpColors(a, b, (f - from) / (to - from));
    if (coverAt(x, z) !== undefined) {
      const n = Math.max(1, meadows.findIndex(([at]) => at >= f));
      meadow.lerpColors(meadows[n - 1][1], meadows[n][1], clamp01((f - meadows[n - 1][0]) / (meadows[n][0] - meadows[n - 1][0])));
      color.lerpColors(undergrowth, mountainPine, smooth(1480, 1650, f));
      color.lerp(meadow, 1 - woodAt(x, z));
    }
    // Стрімкі схили — голий камінь
    color.lerp(rock, smooth(0.3, 0.55, 1 - geometry.attributes.normal.getY(i)) * smooth(1450, 1750, f));
    if (rocky) color.lerp(rock, smooth(1500, 1640, f) * (0.35 + noise(x * 0.5, z * 0.5) * 0.65)); // кам'яні розсипи Горган
    // Улоговини темніші, гребені світліші: об'єм видно й без тіней
    const [col, row] = [i % size, Math.floor(i / size)];
    const at = (c, r) => heights[Math.min(size - 1, Math.max(0, r)) * size + Math.min(size - 1, Math.max(0, c))];
    const around = (at(col - 5, row) + at(col + 5, row) + at(col, row - 5) + at(col, row + 5)) / 4;
    color.multiplyScalar(1 + Math.min(0.22, Math.max(-0.38, (heights[i] - around) * 0.16)));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Рельєф ділимо на клаптики: ті, що за спиною в камери, відеокарта не малює
  const material = groundMaterial();
  const group = new THREE.Group();
  const step = Math.ceil((size - 1) / 10);
  for (let row = 0; row < size - 1; row += step) {
    for (let col = 0; col < size - 1; col += step) {
      await breatheIfLong();
      const index = [];
      const box = new THREE.Box3();
      const [bottom, right] = [Math.min(size - 1, row + step), Math.min(size - 1, col + step)];
      for (let r = row; r <= bottom; r += 1) {
        for (let k = col; k <= right; k += 1) {
          const i = r * size + k;
          box.expandByPoint(point.fromBufferAttribute(position, i));
          if (r < bottom && k < right) index.push(i, i + size, i + 1, i + size, i + size + 1, i + 1);
        }
      }
      const patch = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) patch.setAttribute(name, geometry.attributes[name]);
      patch.setIndex(index);
      patch.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      group.add(new THREE.Mesh(patch, material));
    }
  }
  return group;
}

/** Смерека: стовбур і чотири яруси гілок, темніші знизу; бук: нерівна крона на стовбурі. */
function treeShape(beech) {
  const part = (geometry, dark, light) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.computeBoundingBox();
    const { min, max } = flat.boundingBox;
    const { position } = flat.attributes;
    const shade = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) shade.fill(lerp(dark, light, (position.getY(i) - min.y) / (max.y - min.y)), i * 3, i * 3 + 3);
    flat.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    return flat;
  };
  let parts;
  if (beech) {
    const crown = new THREE.IcosahedronGeometry(0.5, 2);
    const { position } = crown.attributes;
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i);
      const lump = 0.78 + noise(point.x * 4 + 20, point.y * 4 + point.z * 3 + 20) * 0.45; // однаково для спільних вершин — без щілин
      position.setXYZ(i, point.x * lump * 1.15, point.y * lump + 0.6, point.z * lump * 1.15);
    }
    // Нормалі від центра: крона пухка, без видимих граней
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).setY(position.getY(i) - 0.55).normalize();
      crown.attributes.normal.setXYZ(i, point.x, point.y, point.z);
    }
    parts = [part(crown, 0.5, 1.2), part(new THREE.CylinderGeometry(0.04, 0.06, 0.4, 5, 1, true).translate(0, 0.15, 0), 0.4, 0.4)];
  } else {
    parts = [[0.62, 0.42, 0.1], [0.5, 0.38, 0.3], [0.36, 0.34, 0.49], [0.22, 0.34, 0.67]]
      .map(([radius, height, y]) => part(new THREE.ConeGeometry(radius, height, 8, 1, true).translate(0, y + height / 2, 0), 0.68, 1.25));
    parts.push(part(new THREE.CylinderGeometry(0.05, 0.07, 0.3, 5, 1, true), 0.4, 0.4));
  }
  const tree = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    tree.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(parts.flatMap((p) => [...p.attributes[name].array])), 3));
  }
  return tree;
}

/** Без вироджених трикутників: на вістрі конуса three.js лишає порожні, а відеокарта рахує й їх. */
function solid(geometry) {
  const { position } = geometry.attributes;
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  const kept = [];
  for (let i = 0; i < position.count; i += 3) {
    [a, b, c].forEach((point, k) => point.fromBufferAttribute(position, i + k));
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-12) kept.push(i, i + 1, i + 2);
  }
  const result = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(geometry.attributes)) {
    result.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(kept.flatMap((i) => [...array.subarray(i * itemSize, (i + 1) * itemSize)])), itemSize));
  }
  return result;
}

/** Проста смерека для дальніх схилів. */
function farTree() {
  const cones = [[0.6, 0.62, 0.05], [0.4, 0.55, 0.45]].map(([radius, height, y]) => new THREE.ConeGeometry(radius, height, 6, 1, true).translate(0, y + height / 2, 0).toNonIndexed());
  const tree = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) tree.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(cones.flatMap((cone) => [...cone.attributes[name].array])), 3));
  return tree;
}

/** Ліс там, де він є насправді: докладні дерева біля стежки, прості — далі, вище межі лісу — гірська сосна (жереп). */
function forest(near, far, trail, keepClear, beech = 0) {
  const kind = (geometry, count, vertexColors) => ({ geometry: solid(geometry), limit: count, count: 0, material: new THREE.MeshLambertMaterial({ vertexColors }), cells: new Map() });
  const spruces = kind(treeShape(false), near, true);
  const beeches = beech ? kind(treeShape(true), near, true) : null;
  const distant = kind(farTree(), far, false);
  const pines = kind(treeShape(true).scale(1, 0.8, 1).translate(0, -0.1, 0), Math.round(near * 0.7), true);
  // Зайняті клітинки 1×1 і клітинки 8×8 уздовж стежки: перевірка швидка й на довгому траверсі
  const cellOf = (x, z) => Math.round(x) * 10000 + Math.round(z);
  const busy = new Set();
  keepClear.forEach(([p, gap]) => {
    for (let dx = -gap; dx <= gap; dx += 1) for (let dz = -gap; dz <= gap; dz += 1) if (dx * dx + dz * dz < gap * gap) busy.add(cellOf(p.x + dx, p.z + dz));
  });
  const close = new Set();
  trail.forEach((p) => {
    for (let dx = -5; dx <= 5; dx += 1) for (let dz = -5; dz <= 5; dz += 1) if (dx * dx + dz * dz <= 25) close.add(cellOf(p.x / 8 + dx, p.z / 8 + dz));
  });
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  const put = (trees, x, y, z, width, height, tint) => {
    if (trees.count >= trees.limit) return;
    matrix.compose(new THREE.Vector3(x, y, z), turn.setFromAxisAngle(up, random() * 6.3), new THREE.Vector3(width, height, width));
    const cell = `${Math.floor(x / 55)} ${Math.floor(z / 55)}`;
    if (!trees.cells.has(cell)) trees.cells.set(cell, []);
    trees.cells.get(cell).push([matrix.clone(), tint.clone()]);
    trees.count += 1;
  };
  for (const [limit, radius, detailed] of [[near, 40, true], [far, 170, false]]) {
    for (let tries = 0, placed = 0; placed < limit && tries < limit * 5; tries += 1) {
      const from = trail[Math.floor(random() * trail.length)];
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * radius;
      const x = from.x + Math.cos(a) * r;
      const z = from.z + Math.sin(a) * r;
      if (busy.has(cellOf(x, z)) || close.has(cellOf(x / 8, z / 8)) !== detailed) continue;
      const y = heightAt(x, z);
      const f = belt(metres(y));
      const cover = coverAt(x, z);
      const edge = 1500 + random() * 130; // верхня межа лісу нерівна
      const open = cover === undefined ? f > edge : cover !== '1' && cover !== '2';
      if ((open && random() > 0.012) || lakeAt(x, z, 0.8)) continue;
      if (cover === '2' || f > edge) {
        if (!detailed || f > 1900) continue;
        const width = 0.6 + random() * 0.8;
        put(pines, x, y - 0.1, z, width, width * (0.7 + random() * 0.4), color.setHSL(0.27 + random() * 0.05, 0.36, 0.15 + random() * 0.08));
      } else {
        const height = (2 + random() * 1.7) * (1 - smooth(1350, 1650, f) * 0.45);
        const leafy = random() < beech * (1 - smooth(1250, 1450, f) * 0.6);
        color.setHSL(leafy ? 0.24 + random() * 0.07 : 0.32 + random() * 0.05, leafy ? 0.4 : 0.34, (leafy ? 0.2 : 0.15) + random() * 0.09);
        if (!detailed) put(distant, x, y - 0.2, z, height * 0.62, height * (leafy ? 0.75 : 1), color);
        else if (leafy) put(beeches, x, y - 0.1, z, height * 0.75, height * 0.8, color);
        else put(spruces, x, y - 0.1, z, height * 0.62, height, color);
      }
      placed += 1;
    }
  }
  // Окремий гайок на кожну ділянку: ті, що поза кадром, відеокарта не малює
  return [spruces, beeches, distant, pines].filter(Boolean).flatMap(({ geometry, material, cells }) => [...cells.values()].map((trees) => {
    const grove = new THREE.InstancedMesh(geometry, material, trees.length);
    trees.forEach(([place, tint], i) => {
      grove.setMatrixAt(i, place);
      grove.setColorAt(i, tint);
    });
    return grove;
  }));
}

/** Струмки — вузькі стрічки води, що лягають на рельєф. */
function streams(material) {
  const vertices = [];
  for (const { wide, line } of land?.streams || []) {
    const points = line.map(([east, north]) => [(east * 1000) / UNIT, (north * -1000) / UNIT]);
    let before = null;
    points.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = points[i];
      const length = Math.hypot(bx - ax, bz - az);
      if (!length) return;
      const steps = Math.max(1, Math.ceil(length));
      const half = wide ? 0.42 : 0.11;
      const [sx, sz] = [(-(bz - az) / length) * half, ((bx - ax) / length) * half];
      for (let k = before ? 1 : 0; k <= steps; k += 1) {
        const [x, z] = [lerp(ax, bx, k / steps), lerp(az, bz, k / steps)];
        // Обидва береги на одній висоті, трохи над землею: вода не ховається в схилі
        const y = Math.max(heightAt(x + sx, z + sz), heightAt(x - sx, z - sz), heightAt(x, z)) + 0.07;
        const now = [[x + sx, y, z + sz], [x - sx, y, z - sz]];
        if (before) vertices.push(...before[0], ...now[0], ...before[1], ...now[0], ...now[1], ...before[1]);
        before = now;
      }
    });
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(vertices), 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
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
function waterfall(end, from, scale = 1.6) {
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
  group.position.copy(end).add(new THREE.Vector3(end.x - from.x, 0, end.z - from.z).setLength(scale * 3));
  group.position.y = heightAt(group.position.x, group.position.z);
  group.scale.setScalar(scale);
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

/** Хати там, де на супутниковій карті забудова: стіни, дахи й вікна — по одному виклику на всі. */
function houses(trail) {
  const spots = [];
  const near = 45;
  for (let tries = 0; land && tries < 60000 && spots.length < 70; tries += 1) {
    const from = trail[Math.floor(random() * trail.length)];
    const [x, z] = [from.x + (random() - 0.5) * near * 2, from.z + (random() - 0.5) * near * 2];
    if (coverAt(x, z) !== '4' || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 3.2) || trail.some((p) => Math.hypot(p.x - x, p.z - z) < 2)) continue;
    spots.push({ x, y: heightAt(x, z), z });
  }
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const one = new THREE.Vector3(0.8, 0.8, 0.8);
  const meshes = [
    [new THREE.BoxGeometry(2, 1.3, 1.5).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: '#d9c7a4' })],
    [new THREE.ConeGeometry(1.75, 1.3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, 1.75, 0), new THREE.MeshLambertMaterial({ color: '#6b4636', flatShading: true })],
    [new THREE.BoxGeometry(1.3, 0.4, 1.53).translate(0, 0.6, 0), new THREE.MeshBasicMaterial({ color: '#ffcf7a' })],
  ].map(([geometry, material]) => new THREE.InstancedMesh(geometry, material, spots.length));
  spots.forEach(({ x, y, z }, i) => {
    matrix.compose(new THREE.Vector3(x, y, z), turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * Math.PI), one);
    meshes.forEach((mesh) => mesh.setMatrixAt(i, matrix));
  });
  return { spots, meshes };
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
        vec3 c = mix(low, top, smoothstep(0.0, 0.36, d.y));
        float s = max(dot(d, sun), 0.0);
        c += glow * (pow(s, 6.0) * 0.22 + smoothstep(0.9988, 0.9993, s) * 0.9);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
}

/** Створює сцену. render(climb, intro, time): climb — частка підйому, intro — 0…1, наближення від загального плану до стежки. */
/** small — телефон, light — слабкий комп'ютер: менше дерев, хмар і сніжинок, рідша сітка рельєфу. */
export async function createScene(canvas, { small, light = small, route }) {
  const place = async () => {
    const res = await fetch(`data/relief/land-${route || 'home'}.json`);
    if (!res.ok) throw new Error(`land: HTTP ${res.status}`);
    return res.json();
  };
  // Без карти місцевості сцена теж працює: ліс тоді росте просто до верхньої межі
  const [home, around] = await Promise.all([loadGround(route ? `climb-${route}` : 'home', light ? 361 : 451), place().catch(() => null), ready]);
  land = around;
  await breathe();
  const stops = home.stops || [{ at: 1, kind: 'peak' }];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !light, powerPreference: 'high-performance' });
  renderer.debug.checkShaderErrors = false; // перевірка змушує чекати на відеокарту
  const FINEST = Math.min(window.devicePixelRatio, 1.5);
  let ratio = FINEST;
  renderer.setPixelRatio(ratio);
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
  // Озер дорогою буває кілька — мета те, чий берег найближче до кінця підйому
  const fromShore = ({ middle, radius }) => Math.hypot(middle[0] - sampleAt(goal.at).x, middle[1] - sampleAt(goal.at).z) - radius;
  const lake = goal.kind === 'lake' && lakes.reduce((best, item) => (!best || fromShore(item) < fromShore(best) ? item : best), null);
  samples.at(-1).far = length;
  const ways = route ? headings(samples, count, goal.at, lake) : null;
  const cameraSamples = cameraPath(samples, count, ways, lake && { lake, from: goal.at });
  // Точка на ламаній: climb 0…1 → position
  const along = (points, climb, target) => {
    const at = clamp01(climb) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(at));
    return target.lerpVectors(points[i], points[i + 1], at - i);
  };
  const falls = goal.kind === 'waterfall' ? waterfall(samples.at(-1), samples.at(-14)) : null;
  const flows = falls ? [falls] : [];
  const clear = [...samples.filter((_, i) => i % 2 === 0).map((p) => [p, 2.4]), ...cameraSamples.map((p) => [p, 5])];
  if (falls) {
    scene.add(falls.group);
    for (let k = 0; k <= 1; k += 0.1) clear.push([new THREE.Vector3().lerpVectors(falls.group.position, cameraSamples.at(-1), k), 7 - k * 3]);
  }
  await breathe();
  scene.add(await terrain(home.rocky));
  await breathe();

  // Хати: справжня забудова, а де її на карті немає — кілька умовних біля старту й фінішу
  const { spots, meshes } = houses(samples);
  if (spots.length) scene.add(...meshes);
  spots.forEach((spot) => clear.push([spot, 2.5]));
  [samples[0], ...(stops.some((stop) => stop.kind === 'village') ? [samples.at(-1)] : [])].forEach((end) => {
    if (spots.filter((spot) => Math.hypot(spot.x - end.x, spot.z - end.z) < 25).length < 4) scene.add(village(end));
    clear.push([end, 8]);
  });

  // Вказівники, джерела, укриття — там, де вони є в OpenStreetMap; підпис видно зблизька
  const labels = [];
  const addLabel = (text, position, reach) => {
    const sprite = label(text);
    sprite.position.copy(position);
    sprite.visible = false;
    sprite.material.opacity = 0;
    renderer.initTexture(sprite.material.map); // заздалегідь, щоб не було ривка посеред гортання
    scene.add(sprite);
    labels.push({ sprite, reach });
  };
  // Назва зі словника сайту, далі англійська з карти; без перекладу — запасний підпис («Укриття»)
  const nameOf = ({ name, en }, spare) => {
    const own = t(name || '');
    return lang === 'uk' || own !== name ? own : en || spare || own;
  };
  const taken = stops.filter((stop) => stop.kind === 'peak').map((stop) => sampleAt(stop.at));
  const spotOf = ([east, north], apart) => {
    const point = new THREE.Vector3((east * 1000) / UNIT, 0, (north * -1000) / UNIT);
    const nearest = samples.reduce((best, p) => (Math.hypot(p.x - point.x, p.z - point.z) < Math.hypot(best.x - point.x, best.z - point.z) ? p : best));
    // Щоб не стояло просто на лінії стежки
    const gap = Math.hypot(nearest.x - point.x, nearest.z - point.z);
    if (gap < 1.6) point.set(nearest.x + 1.6, 0, nearest.z + 0.6);
    // Хрест, прапор і вказівник на одній вершині розставляємо поруч
    for (let i = 1; apart && i < 9 && taken.some((p) => Math.hypot(p.x - point.x, p.z - point.z) < 2.2); i += 1) point.set(nearest.x + Math.cos(i * 0.8) * 2.6, 0, nearest.z + Math.sin(i * 0.8) * 2.6);
    if (apart) taken.push(point);
    point.y = heightAt(point.x, point.z);
    return { point, nearest };
  };
  (land?.things || []).forEach((thing) => {
    const { point, nearest } = spotOf(thing.at, true);
    if (lakeAt(point.x, point.z, 3.5) || (falls && falls.group.position.distanceTo(point) < 14)) return;
    let model;
    if (thing.kind === 'waterfall') {
      const small = waterfall(point, nearest, 0.55);
      flows.push(small);
      model = small.group;
    } else {
      model = landmark(thing.kind);
      model.position.copy(point);
      model.rotation.y = Math.atan2(nearest.x - point.x, nearest.z - point.z);
    }
    scene.add(model);
    clear.push([point, 3]);
    const title = { guidepost: 'Вказівник', board: 'Карта місцевості', hut: 'Притулок', shelter: 'Укриття', camp: 'Місце для намету', viewpoint: 'Краєвид', spring: 'Джерело', waterfall: 'Водоспад', cross: 'Хрест', memorial: 'Пам\'ятний знак' }[thing.kind];
    addLabel(thing.name ? nameOf(thing, t(title)) : t(title), point.clone().setY(point.y + 3.6), 34);
  });
  // Назви довколишніх вершин
  (land?.peaks || []).forEach((peak) => {
    const { point } = spotOf(peak.at);
    addLabel(peak.ele ? `${nameOf(peak)} · ${t(`${peak.ele} м`)}` : nameOf(peak), point.setY(point.y + 6.5), 230);
  });
  // Отари на відкритій полонині біля стежки
  const pasture = samples.filter((p) => coverAt(p.x, p.z) === '0' && belt(metres(p.y)) > 1430 && belt(metres(p.y)) < 1850);
  if (pasture.length > 20) {
    const flock = sheep([0.3, 0.7].flatMap((share) => {
      const center = pasture[Math.floor(share * pasture.length)];
      const a = random() * 6.3;
      return Array.from({ length: 11 }, () => {
        const [x, z] = [center.x + Math.cos(a) * 7 + (random() - 0.5) * 7, center.z + Math.sin(a) * 7 + (random() - 0.5) * 7];
        return { x, y: heightAt(x, z), z, turn: random() * 6.3 };
      });
    }));
    scene.add(flock);
  }

  await breathe();
  const nearTrees = Math.min(14000, Math.max(5000, length * 22));
  const share = light ? 0.36 : 1;
  scene.add(...forest(Math.round(nearTrees * share), Math.round(15000 * share), samples, clear, home.beech));
  await breathe();
  const { material: waterMaterial, surfaces } = water();
  if (surfaces.length) scene.add(...surfaces);
  scene.add(streams(waterMaterial));
  stops.filter((stop) => stop.name === 'Піп Іван').forEach((stop) => scene.add(observatory(sampleAt(stop.at))));

  // Стежка: тьмяна попереду, світиться там, де вже пройдено
  await breathe();
  const curve = new THREE.CatmullRomCurve3(samples);
  curve.arcLengthDivisions = LAST * 3;
  const TUBE = Math.max(900, LAST * 2);
  const tube = (radius, material) => new THREE.Mesh(new THREE.TubeGeometry(curve, TUBE, radius, 5), material);
  scene.add(tube(0.09, new THREE.MeshBasicMaterial({ color: '#d9ffe2', transparent: true, opacity: 0.5 })));
  // Колір — як маркування: на Говерлу стежка зелена
  const walked = tube(0.18, new THREE.MeshBasicMaterial({ color: route ? '#ffffff' : '#4dff88', vertexColors: Boolean(route), fog: false }));
  scene.add(walked);
  await breathe();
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
  const clouds = Array.from({ length: light ? 16 : 38 }, () => {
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
  const motes = dots(light ? 160 : 420, () => [(random() - 0.5) * 70, (random() - 0.5) * 44, (random() - 0.5) * 70],
    new THREE.PointsMaterial({ map: glow, color: '#ffffff', size: 0.34, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));

  // Негода біля вершини Говерли: сніжинки в кубі довкола камери, що повертаються згори, коли впадуть
  const FLAKES = light ? 800 : 2200;
  const ROOM = 26;
  const flakes = route ? null : dots(FLAKES, () => [random() * ROOM, random() * ROOM, random() * ROOM],
    new THREE.PointsMaterial({ map: softDot([[0, 1], [0.55, 0.9], [1, 0]]), color: '#ffffff', size: 0.15, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  const flakesFrom = flakes && flakes.geometry.attributes.position.array.slice();
  const wrap = (value) => ((value % ROOM) + ROOM) % ROOM - ROOM / 2;
  let fallen = 0;
  function snow(storm, time, step) {
    // Сніг розходиться за часом, а не за прокруткою: спершу поодинокі сніжинки, далі густіше, навіть коли гортають швидко
    fallen += (storm - fallen) * (1 - Math.exp(-step * 0.9));
    flakes.visible = fallen > 0.004;
    if (!flakes.visible) return;
    flakes.geometry.setDrawRange(0, Math.ceil(FLAKES * fallen ** 1.5));
    flakes.material.opacity = 0.9 * smooth(0, 0.35, fallen);
    const { x, y, z } = camera.position;
    const points = flakes.geometry.attributes.position;
    for (let i = 0; i < FLAKES; i += 1) {
      const drift = Math.sin(time * 0.8 + i) * 0.7;
      points.setXYZ(i, x + wrap(flakesFrom[i * 3] + time * 1.5 + drift - x), y + wrap(flakesFrom[i * 3 + 1] - time * (1.3 + (i % 5) * 0.25) - y), z + wrap(flakesFrom[i * 3 + 2] + drift - z));
    }
    points.needsUpdate = true;
  }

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
    flows.forEach(({ wet }) => wet.color.set(night ? '#6f8ba6' : '#ffffff'));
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
  const screen = new THREE.Vector3();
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

  let drawnAt = 0;
  function render(climb, intro, time) {
    const step = Math.min(0.1, Math.max(0, time - drawnAt));
    drawnAt = time;
    along(samples, climb, here);
    along(cameraSamples, climb, position);
    if (route) {
      const at = clamp01(climb) * (count - 1);
      const i = Math.min(count - 2, Math.floor(at));
      const ahead = 13 * (1 - smooth(0.93, 1, climb));
      look.set(here.x + lerp(ways[i].x, ways[i + 1].x, at - i) * ahead, here.y + ahead * 0.3, here.z + lerp(ways[i].y, ways[i + 1].y, at - i) * ahead);
      if (lake) look.lerp(lakeCenter, smooth(goal.at - 0.12, goal.at, climb));
    } else {
      look.copy(here).lerp(summit, lerp(0.14, 0.1, climb));
      look.y += lerp(5, 0, climb);
    }
    const k = smooth(0, 1, intro);
    camera.position.lerpVectors(from, position, k);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 4) + Math.sin(time * 0.4) * 0.25;
    look.lerpVectors(overview, look, k);
    camera.lookAt(look);

    flows.forEach(({ flow }) => { flow.offset.y = time * 0.6; });
    camera.updateMatrixWorld();
    const shown = [];
    labels.forEach(({ sprite, reach }) => {
      const away = sprite.position.distanceTo(camera.position);
      let target = k > 0.6 ? 1 - smooth(reach * 0.75, reach, away) : 0;
      // Підписи, що налізли б один на одного, показуємо по одному
      const { x, y } = screen.copy(sprite.position).project(camera);
      const half = sprite.scale.x / camera.aspect;
      // …і не лізли на текст ліворуч, на позначки висоти праворуч чи за край екрана
      const onText = small ? x + half > 0.6 && y > -0.15 && y < 0.7 : (x - half < -0.1 && y < 0.25) || (x + half > 0.8 && Math.abs(y) < 0.6);
      if (onText || Math.abs(x) + half > 0.98) target = 0;
      if (shown.some((other) => Math.abs(other.x - x) < (other.half + half) * 1.15 && Math.abs(other.y - y) < 0.075)) target = 0;
      if (target) shown.push({ x, y, half });
      // З'являються й зникають поступово, а не блимають
      sprite.material.opacity += (target - sprite.material.opacity) * (1 - Math.exp(-step * 6));
      sprite.visible = sprite.material.opacity > 0.01;
    });

    // Стежка рахує індекси порціями по кільцю труби (5 граней × 6 індексів)
    walked.geometry.setDrawRange(0, Math.round(walkedShare(climb) * TUBE) * 30);
    marker.position.copy(here).y += 0.3;
    marker.scale.setScalar(4.4 + Math.sin(time * 2.4) * 0.6);

    scene.fog.color.lerpColors(colors.low[0], colors.low[1], climb);
    scene.fog.near = lerp(70, 130, climb) + (1 - k) * 90;
    scene.fog.far = lerp(620, 920, climb) + (1 - k) * 100;
    if (flakes) {
      // Туман густішає перед вершиною й розходиться на ній, щоб відкрити краєвид
      const storm = smooth(0.58, 0.88, climb);
      const veil = storm * (1 - smooth(0.88, 1, climb));
      scene.fog.near = lerp(scene.fog.near, 2, veil);
      scene.fog.far *= (62 / scene.fog.far) ** veil; // густішає рівно, без стрибка наприкінці
      snow(storm * lerp(0.45, 1, veil), time, step);
    }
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

  /** Відеокарта не встигає — трохи менше пікселів. Кроки дрібні, тож ока не чіпляють; hard — для зовсім слабкої, далі й швидше.
      Повертає false, коли полегшувати вже нікуди. */
  const lighten = (hard) => {
    const least = FINEST * (hard ? 0.6 : 0.88);
    if (ratio <= least) return false;
    ratio = Math.max(least, ratio - FINEST * (hard ? 0.1 : 0.04));
    renderer.setPixelRatio(ratio);
    resize();
    return true;
  };
  setNight(false);
  // Прапорці й шейдери готові до першого показу — перше гортання без затримки
  await renderer.compileAsync(scene, camera);
  return { render, resize, setNight, lighten };
}
