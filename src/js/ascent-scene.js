// 3D-Говерла на головній (three.js): справжній рельєф і зелена стежка із Заросляка, що світиться слідом за прокруткою.
// Висоти й стежка — з data/relief/home.* (scripts/make-relief.mjs). Ліс і будиночки умовні.
// Модуль вантажиться окремо (import() у ascent.js), тож текст і меню його не чекають.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const UNIT = 15; // метрів в одиниці сцени
const LIFT = 1.4; // у стільки разів збільшено висоту — про це сказано в підписі
const BASE = 1263; // м, висота Заросляка: у сцені це нуль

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

async function loadGround(step) {
  const [home, buffer] = await Promise.all(['home.json', 'home.bin'].map(async (name, i) => {
    const res = await fetch(`data/relief/${name}`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return i ? res.arrayBuffer() : res.json();
  }));
  const source = new Int16Array(buffer);
  const size = (home.size - 1) / step + 1;
  const heights = new Float32Array(size * size);
  for (let i = 0; i < heights.length; i += 1) heights[i] = ((source[Math.floor(i / size) * step * home.size + (i % size) * step] - BASE) / UNIT) * LIFT;
  ground = { size, reach: (home.reach * 1000) / UNIT, heights };
  return home;
}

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

/** Точки камери: позаду й вище мандрівника, обличчям до вершини; рельєф не затуляє стежку. */
function cameraPath(trail, count) {
  const summit = trail.at(-1);
  const back = Math.atan2(trail[0].z - summit.z, trail[0].x - summit.x);
  const raw = Array.from({ length: count }, (_, i) => {
    const climb = i / (count - 1);
    const here = trail[Math.round(climb * (trail.length - 1))];
    const angle = back + lerp(-0.45, 0.35, climb);
    const distance = lerp(50, 34, climb);
    const point = new THREE.Vector3(here.x + Math.cos(angle) * distance, here.y + lerp(12, 11, climb), here.z + Math.sin(angle) * distance);
    for (let k = 0.15; k <= 1; k += 0.05) {
      const clear = heightAt(lerp(here.x, point.x, k), lerp(here.z, point.z, k)) + 5 * k;
      point.y = Math.max(point.y, here.y + (clear - here.y) / k);
    }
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

function terrain() {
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
    const f = Math.min(2061, Math.max(400, metres(position.getY(i)) + (noise(x * 0.16, z * 0.16) - 0.5) * 130));
    const next = Math.max(1, bands.findIndex(([at]) => at >= f));
    const [from, a] = bands[next - 1];
    const [to, b] = bands[next];
    color.lerpColors(a, b, (f - from) / (to - from));
    // Стрімкі схили — голий камінь
    color.lerp(rock, smooth(0.3, 0.55, 1 - geometry.attributes.normal.getY(i)) * smooth(1450, 1750, f));
    color.multiplyScalar(0.88 + hash(x, z) * 0.24);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

function forest(count, keepClear) {
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(0.62, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ flatShading: true }), count);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let placed = 0;
  for (let tries = 0; placed < count && tries < count * 14; tries += 1) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 190;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt(x, z);
    // Межа лісу на Говерлі — близько 1500–1600 м
    const f = metres(y);
    const density = 1 - smooth(1470, 1620, f) * 0.95 - smooth(1620, 1700, f);
    if (random() > density || keepClear.some(([p, gap]) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue;
    const size = (1.7 + random() * 1.9) * (1 - smooth(1350, 1700, f) * 0.5);
    matrix.makeScale(size * 0.62, size, size * 0.62).setPosition(x, y - 0.25, z);
    trees.setMatrixAt(placed, matrix);
    trees.setColorAt(placed, color.setHSL(0.37 + random() * 0.05, 0.36, 0.13 + random() * 0.1));
    placed += 1;
  }
  trees.count = placed;
  return trees;
}

/** Спортбаза «Заросляк»: кілька умовних будинків біля початку стежки. */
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
export async function createScene(canvas, { small }) {
  const home = await loadGround(small ? 2 : 1);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#ffffff', 45, 340);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 1500);

  const samples = Array.from({ length: 320 }, (_, i) => {
    const at = (i / 319) * (home.trail.length - 1);
    const k = Math.min(home.trail.length - 2, Math.floor(at));
    const [x, z] = [0, 1].map((axis) => (lerp(home.trail[k][axis], home.trail[k + 1][axis], at - k) * (axis ? -1000 : 1000)) / UNIT);
    return new THREE.Vector3(x, heightAt(x, z) + 0.45, z);
  });
  const cameraSamples = cameraPath(samples, 80);
  // Точка на ламаній: climb 0…1 → position
  const along = (points, climb, target) => {
    const at = clamp01(climb) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(at));
    return target.lerpVectors(points[i], points[i + 1], at - i);
  };
  scene.add(terrain());
  scene.add(forest(small ? 3000 : 9000, [...samples.filter((_, i) => i % 2 === 0).map((p) => [p, 3]), ...cameraSamples.map((p) => [p, 5])]));
  scene.add(village(samples[0]));

  // Стежка: тьмяна попереду, світиться там, де вже пройдено
  const curve = new THREE.CatmullRomCurve3(samples);
  const TUBE = 900;
  const tube = (radius, material) => new THREE.Mesh(new THREE.TubeGeometry(curve, TUBE, radius, 5), material);
  scene.add(tube(0.09, new THREE.MeshBasicMaterial({ color: '#d9ffe2', transparent: true, opacity: 0.5 })));
  // Колір — як маркування: стежка зелена
  const walked = tube(0.18, new THREE.MeshBasicMaterial({ color: '#4dff88', fog: false }));
  scene.add(walked);
  const glow = softDot([[0, 1], [0.12, 0.9], [0.3, 0.3], [1, 0]]);
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ffd28a', blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(marker);

  // Прапор на вершині
  const top = samples.at(-1);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.4), new THREE.MeshLambertMaterial({ color: '#e8e8e4' }));
  pole.position.copy(top).y += 2;
  const cloth = ['#2f6fd0', '#ffd23f'].map((color, i) => {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(2, 0.62, 8, 1), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    strip.position.set(top.x + 1.03, top.y + 3.8 - i * 0.62, top.z);
    strip.userData.x = Float32Array.from({ length: strip.geometry.attributes.position.count }, (_, v) => strip.geometry.attributes.position.getX(v));
    return strip;
  });
  scene.add(pole, ...cloth);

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
  const summit = samples.at(-1);
  // Загальний план: уся гора від початку стежки до вершини
  const back = Math.atan2(samples[0].z - summit.z, samples[0].x - summit.x) - 0.35;
  const from = new THREE.Vector3(summit.x + Math.cos(back) * 262, 74, summit.z + Math.sin(back) * 262);
  const overview = new THREE.Vector3().lerpVectors(samples[0], summit, 0.6).setY(34);

  function render(climb, intro, time) {
    along(samples, climb, here);
    along(cameraSamples, climb, position);
    look.copy(here).lerp(summit, lerp(0.14, 0.1, climb));
    look.y += lerp(5, 0, climb);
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
      cloud.position.set(Math.cos(a + time * speed) * r, y, Math.sin(a + time * speed) * r);
    });
    cloth.forEach((strip) => {
      const points = strip.geometry.attributes.position;
      strip.userData.x.forEach((x, v) => points.setZ(v, Math.sin(x * 3 - time * 5) * 0.16 * (x + 1)));
      points.needsUpdate = true;
    });
    renderer.render(scene, camera);
  }

  // TubeGeometry ділить криву за довжиною з урахуванням підйому, а climb — за відстанню на карті
  const lengths = curve.getLengths(319);
  function walkedShare(climb) {
    const at = clamp01(climb) * 319;
    const i = Math.min(318, Math.floor(at));
    return lerp(lengths[i], lengths[i + 1], at - i) / lengths[319];
  }

  return { render, resize, setNight };
}
