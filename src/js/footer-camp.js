// 3D-табір у футері: намет, ватра, ліс і хребти. Тло прозоре — небо малює CSS (.site-footer), тож сцена пасує обом темам.
// Модуль вантажиться окремо (import() у site.js), коли людина догортала до футера. Нерухомий кадр знімає scripts/make-posters.mjs.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';
import { darknessAt, QUIET, stepAfter } from './evening.js';

const MOODS = {
  day: { sky: '#f4fbff', ground: '#6d8060', ambient: 1.9, sun: '#ffe2b4', power: 2.7, disc: '#ffe9b0', halo: '#ffdf9e', haze: 0.45, fire: 9, glow: 0.18, smoke: 0.34 },
  dusk: { sky: '#ffd3b8', ground: '#5b5a48', ambient: 1.45, sun: '#ff9858', power: 2.4, disc: '#ffb45e', halo: '#ff8f4a', haze: 0.75, fire: 20, glow: 0.34, smoke: 0.26 },
  night: { sky: '#8fb0c4', ground: '#15221f', ambient: 0.85, sun: '#b5cdf0', power: 0.8, disc: '#f4f3e6', halo: '#b9cfe0', haze: 0.28, fire: 42, glow: 0.55, smoke: 0.16 },
};
const FIRE = new THREE.Vector3(1.4, 0, 1);
const TENT = new THREE.Vector3(-2.4, 1, 0);
const FOX_FROM = new THREE.Vector3(8.6, 0, -3);
const FOX_TO = new THREE.Vector3(3.3, 0, -0.7);
const LANTERN = new THREE.Color('#ffd98a');
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Стале «випадкове» число: табір однаковий щоразу, і кадр-заставка збігається зі сценою. */
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const matte = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

function add(parent, geometry, material, [x, y, z], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/** М'яка кругла пляма для диму, іскор і сяйва. */
function softDot() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function meadow() {
  const geometry = new THREE.PlaneGeometry(110, 26, 130, 30).rotateX(-Math.PI / 2);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const away = Math.min(1, Math.hypot(x, z) / 8); // біля намету рівно
    position.setY(i, away * (Math.sin(x * 0.35 + z * 0.2) * 0.25 + Math.sin(x * 0.13 - z * 0.3 + 2) * 0.4) + random() * 0.1 - 0.06);
  }
  const mesh = new THREE.Mesh(geometry, matte('#648f4e'));
  mesh.receiveShadow = true;
  return mesh;
}

function ridge(z, base, height, stretch, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-70, -8);
  for (let x = -70; x <= 70; x += 1) {
    shape.lineTo(x, base + height * (Math.abs(Math.sin(x * 0.17 * stretch + z)) + Math.abs(Math.sin(x * 0.41 * stretch + z * 2)) * 0.45) + random() * 0.35);
  }
  shape.lineTo(70, -8);
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false }), matte(color));
  mesh.position.z = z;
  return mesh;
}

/** Смереки: чотири спільні форми на весь ліс, тому їх дешево малювати. */
function forest() {
  const places = [];
  for (let i = 0; i < 190; i += 1) {
    const x = (random() - 0.5) * 74;
    const z = -11 + random() * 12;
    const size = 1 + random() * 1.15;
    if (Math.abs(x) > 5.4 + Math.max(0, z) * 0.6 || z < -9.5) places.push([x, z, size, random() * 6, random()]);
  }
  const group = new THREE.Group();
  const spot = new THREE.Object3D();
  const tint = new THREE.Color();
  [
    [new THREE.CylinderGeometry(0.08, 0.11, 0.5, 5).translate(0, 0.1, 0), '#5a4030'],
    [new THREE.ConeGeometry(0.66, 0.95, 8).translate(0, 0.6, 0), '#2f6349'],
    [new THREE.ConeGeometry(0.51, 0.85, 8).translate(0, 1.1, 0), '#34704f'],
    [new THREE.ConeGeometry(0.34, 0.8, 8).translate(0, 1.6, 0), '#3b7a57'],
  ].forEach(([geometry, color]) => {
    const trees = new THREE.InstancedMesh(geometry, matte('#ffffff'), places.length);
    places.forEach(([x, z, size, turn, shade], i) => {
      spot.position.set(x, -0.05, z);
      spot.rotation.y = turn;
      spot.scale.set(size, size * (1 + shade * 0.25), size);
      spot.updateMatrix();
      trees.setMatrixAt(i, spot.matrix);
      trees.setColorAt(i, tint.set(color).offsetHSL(shade * 0.03 - 0.015, 0, shade * 0.06 - 0.03));
    });
    trees.castShadow = true;
    trees.frustumCulled = false;
    group.add(trees);
  });
  return group;
}

function camp() {
  const group = new THREE.Group();
  const wood = matte('#7a5238');
  const stone = matte('#8f918a');

  const tent = new THREE.Group();
  tent.position.set(-2.6, 0, -0.5);
  tent.rotation.y = 0.75;
  const slope = new THREE.Shape([[-1.35, 0], [0, 1.95], [1.35, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  add(tent, new THREE.ExtrudeGeometry(slope, { depth: 3, bevelEnabled: false }), matte('#e8873a'), [0, 0, -1.5]).name = 'cloth';
  // Відкритий вхід: усередині світиться ліхтар, а поли відгорнуті
  const door = new THREE.Shape([[-0.62, 0], [0, 1.5], [0.62, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  add(tent, new THREE.ShapeGeometry(door), new THREE.MeshBasicMaterial({ color: '#ffd98a' }), [0, 0, 1.52]).name = 'door';
  tent.children.at(-1).castShadow = false;
  [-1, 1].forEach((side) => {
    const flap = new THREE.Shape([[side * 0.62, 0], [0, 1.5], [side * 0.95, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
    const cloth = matte('#c96a26');
    cloth.side = THREE.DoubleSide;
    add(tent, new THREE.ShapeGeometry(flap), cloth, [0, 0, 1.6]);
    [-1.4, 1.4].forEach((z) => add(tent, new THREE.CylinderGeometry(0.03, 0.03, 0.4, 5), wood, [side * 1.75, 0.12, z], [0, 0, side * 0.4]));
  });
  group.add(tent);

  // Рюкзак біля намету
  const pack = new THREE.Group();
  pack.position.set(-0.75, 0, 0.75);
  pack.rotation.set(-0.12, 0.5, 0);
  add(pack, new THREE.BoxGeometry(0.55, 0.8, 0.36), matte('#2f7d86'), [0, 0.42, 0]);
  add(pack, new THREE.BoxGeometry(0.42, 0.34, 0.16), matte('#25646c'), [0, 0.3, 0.24]);
  add(pack, new THREE.CylinderGeometry(0.13, 0.13, 0.72, 8), matte('#e3c26a'), [0, 0.93, 0], [0, 0, Math.PI / 2]);
  group.add(pack);

  // Кострище: камені, дрова й дві колоди, щоб сісти
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2;
    add(group, new THREE.DodecahedronGeometry(0.15 + (i % 3) * 0.03), stone, [FIRE.x + Math.cos(angle) * 0.68, 0.06, FIRE.z + Math.sin(angle) * 0.68], [i, i, 0]);
  }
  for (let i = 0; i < 5; i += 1) add(group, new THREE.CylinderGeometry(0.07, 0.07, 1, 6), wood, [FIRE.x, 0.18, FIRE.z], [0, i * 1.25, 1.25]);
  add(group, new THREE.CylinderGeometry(0.21, 0.21, 1.7, 8), wood, [FIRE.x + 0.1, 0.2, FIRE.z + 1.65], [0, 0.15, Math.PI / 2]);
  add(group, new THREE.CylinderGeometry(0.21, 0.21, 1.5, 8), wood, [FIRE.x + 1.85, 0.2, FIRE.z + 0.1], [0, 1.35, Math.PI / 2]);
  return group;
}

/** Лис дивиться вздовж +x. Лапи й хвіст — окремі частини, бо рухаються. */
function makeFox() {
  const fox = new THREE.Group();
  const body = new THREE.Group();
  const fur = matte('#d9692b');
  const cream = matte('#f6e6d0');
  const dark = matte('#3a2a24');
  const part = (parent, ...rest) => {
    const mesh = add(parent, ...rest);
    mesh.castShadow = false; // карта тіней нерухома, а лис ходить
    return mesh;
  };
  part(body, new THREE.CylinderGeometry(0.17, 0.2, 0.8, 7), fur, [0, 0, 0], [0, 0, Math.PI / 2]);
  part(body, new THREE.IcosahedronGeometry(0.19), cream, [0.38, -0.03, 0]);
  const head = new THREE.Group();
  head.position.set(0.55, 0.24, 0);
  part(head, new THREE.IcosahedronGeometry(0.21), fur, [0, 0, 0]);
  part(head, new THREE.ConeGeometry(0.11, 0.3, 6), cream, [0.24, -0.05, 0], [0, 0, -Math.PI / 2]);
  part(head, new THREE.IcosahedronGeometry(0.035), dark, [0.39, -0.05, 0]);
  [-1, 1].forEach((side) => {
    part(head, new THREE.ConeGeometry(0.08, 0.22, 4), fur, [-0.03, 0.24, side * 0.11]);
    part(head, new THREE.IcosahedronGeometry(0.028), dark, [0.17, 0.05, side * 0.1]);
  });
  const tail = new THREE.Group();
  tail.position.set(-0.4, 0.02, 0);
  part(tail, new THREE.ConeGeometry(0.15, 0.6, 7), fur, [-0.28, 0, 0], [0, 0, -Math.PI / 2]);
  part(tail, new THREE.ConeGeometry(0.13, 0.26, 7), cream, [-0.68, 0, 0], [0, 0, Math.PI / 2]);
  body.add(head, tail);
  const legs = [[0.28, 0.1], [0.28, -0.1], [-0.28, 0.1], [-0.28, -0.1]].map(([x, z]) => part(fox, new THREE.CylinderGeometry(0.045, 0.035, 0.36, 5).translate(0, -0.18, 0), dark, [x, 0.36, z]));
  fox.add(body);
  fox.scale.setScalar(1.6);
  fox.visible = false;

  /** way — від лісу (0) до ватри (1); rest — наскільки лис уже вмостився. */
  return { fox, pose(time, way, rest, leaving) {
    fox.visible = way > 0;
    if (!fox.visible) return;
    fox.position.lerpVectors(FOX_FROM, FOX_TO, way);
    fox.rotation.y = Math.atan2(FOX_FROM.z - FOX_TO.z, FOX_TO.x - FOX_FROM.x) + (leaving ? Math.PI : 0);
    const walking = way < 1 ? 1 : 0;
    legs.forEach((leg, i) => {
      leg.rotation.z = walking * Math.sin(time * 9 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.5;
      leg.position.y = lerp(0.36, 0.1, rest);
      leg.scale.y = lerp(1, 0.25, rest);
    });
    body.position.y = lerp(0.44 + walking * Math.abs(Math.sin(time * 9)) * 0.03, 0.19, rest) + Math.sin(time * 1.8) * 0.008;
    head.rotation.y = Math.sin(time * 0.6) * 0.3 * rest;
    tail.rotation.y = lerp(Math.sin(time * 5) * 0.15, 1.1 + Math.sin(time * 1.3) * 0.18, rest);
  } };
}

export function createCamp(canvas) {
  seed = 11;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // усе, що кидає тінь, нерухоме
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#ffffff', 14, 60);
  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 160);
  const target = new THREE.Vector3(0, 2.15, 0);

  const ambient = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.position.set(-9, 11, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 1024);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 12, bottom: -12, far: 50 });
  sun.shadow.bias = -0.002;
  const lamp = new THREE.PointLight('#ff9a4a', 9, 17, 1.6);
  lamp.position.set(FIRE.x, 1.2, FIRE.z + 0.4);
  scene.add(ambient, sun, lamp, meadow(), ridge(-15, 0, 3, 0.9, '#4a7a62'), ridge(-24, 0.6, 5, 0.7, '#6d9a8a'), forest());
  const site = camp();
  scene.add(site);
  const cloth = site.getObjectByName('cloth').material;
  const door = site.getObjectByName('door').material;
  cloth.emissive.set('#ff9a3c');
  const { fox, pose } = makeFox();
  const log = add(scene, new THREE.CylinderGeometry(0.09, 0.09, 0.9, 6), matte('#8a5f41'), [0, 0, 0]);
  log.castShadow = log.visible = false;
  scene.add(fox);

  const dot = softDot();
  const sprite = (color, blending = THREE.NormalBlending) => {
    const item = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, blending, transparent: true, depthWrite: false, fog: false }));
    scene.add(item);
    return item;
  };
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 48), new THREE.MeshBasicMaterial({ fog: false }));
  disc.position.set(4.4, 8.4, -34);
  scene.add(disc);
  const halo = sprite('#fff');
  halo.position.set(4.4, 8.4, -34.5);
  halo.scale.setScalar(9);
  const glow = sprite('#ff9a3c');
  glow.position.set(FIRE.x, 0.8, FIRE.z - 0.2);
  glow.scale.set(6, 4.6, 1);

  const flames = [['#ff7a1f', 0.36, 1.25, 0], ['#ff9a26', 0.25, 0.95, 0.16], ['#ffb93a', 0.22, 0.85, -0.14], ['#ffe99a', 0.13, 0.55, 0]].map(([color, radius, height, shift], i) => {
    const flame = add(scene, new THREE.ConeGeometry(radius, height, 7).translate(0, height / 2, 0), new THREE.MeshBasicMaterial({ color, fog: false }), [FIRE.x + shift, 0.16, FIRE.z + i * 0.07]);
    flame.castShadow = false;
    return flame;
  });
  const smoke = Array.from({ length: 12 }, () => sprite('#fff'));
  const sparks = Array.from({ length: 9 }, () => sprite('#ffc45e', THREE.AdditiveBlending));

  const burst = Array.from({ length: 22 }, () => sprite('#ffb84e', THREE.AdditiveBlending));
  const flies = Array.from({ length: 16 }, () => sprite('#d8ff7a', THREE.AdditiveBlending));
  renderer.shadowMap.needsUpdate = true;

  const tones = Object.values(MOODS).map((mood) => Object.fromEntries(Object.entries(mood).map(([key, value]) => [key, typeof value === 'string' ? new THREE.Color(value) : value])));
  const mood = { fire: 0, glow: 0, smoke: 0 };
  let skies = [];
  /** Серпанок бере кольори неба з CSS, тож нова палітра сайту не потребує змін тут. Викликати після зміни теми. */
  function readSky() {
    const root = document.documentElement;
    const color = (node, name) => new THREE.Color(`rgb(${getComputedStyle(node).getPropertyValue(name).trim().split(/\s+/).join(',')})`);
    skies = [color(root, '--footer-sky'), color(root, '--footer-dusk'), color(document.querySelector('.footer-night') ?? root, '--footer-sky')];
  }

  /** Світло між днем (0), заходом сонця (0,25) і ніччю (1). Сонце ховається за хребет, а натомість сходить місяць. */
  function setDarkness(dark) {
    const from = dark < 0.25 ? 0 : 1;
    const mix = from ? (dark - 0.25) / 0.75 : dark / 0.25;
    const [a, b] = [tones[from], tones[from + 1]];
    ambient.color.lerpColors(a.sky, b.sky, mix);
    ambient.groundColor.lerpColors(a.ground, b.ground, mix);
    ambient.intensity = lerp(a.ambient, b.ambient, mix);
    sun.color.lerpColors(a.sun, b.sun, mix);
    sun.intensity = lerp(a.power, b.power, mix);
    disc.material.color.lerpColors(a.disc, b.disc, mix);
    halo.material.color.lerpColors(a.halo, b.halo, mix);
    halo.material.opacity = lerp(a.haze, b.haze, mix);
    disc.position.y = halo.position.y = 8.4 - 3 * Math.sin(dark * Math.PI) ** 2;
    scene.fog.color.lerpColors(skies[from], skies[from + 1], mix);
    ['fire', 'glow', 'smoke'].forEach((key) => { mood[key] = lerp(a[key], b[key], mix); });
    cloth.userData.dark = dark;
  }

  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  }

  /** Де на полотні точка сцени, у пікселях CSS. */
  const spot = new THREE.Vector3();
  function locate(point) {
    spot.copy(point).project(camera);
    return [(spot.x + 1) / 2 * canvas.clientWidth, (1 - spot.y) / 2 * canvas.clientHeight];
  }

  /** time — секунди; pointer.x / pointer.y — від −0,5 до 0,5.
      show — вечір біля ватри: heat — сила вогню, flare — секунди від спалаху, toss — політ поліна (0–1), flies, lantern, way, rest, leaving. */
  function render(time, pointer, { heat = 1, flare = 9, toss = 0, flies: glowing = 0, lantern = 1, way = 0, rest = 0, leaving = false } = {}) {
    const flash = Math.exp(-flare * 2.2);
    const size = heat + flash * 0.9;
    camera.position.set(pointer.x * 4, 3.5 - pointer.y * 1.4, 13);
    camera.lookAt(target);
    flames.forEach((flame, i) => {
      flame.scale.set((1 + Math.sin(time * 9 + i) * 0.12) * Math.sqrt(size), (1 + Math.sin(time * 11 + i * 2) * 0.2) * size, 1);
      flame.rotation.z = Math.sin(time * 5 + i * 1.7) * 0.09;
    });
    lamp.intensity = mood.fire * size * (1 + Math.sin(time * 13) * 0.09 + Math.sin(time * 7.3) * 0.09);
    glow.material.opacity = Math.min(0.9, mood.glow * size) * (1 + Math.sin(time * 10) * 0.08);
    smoke.forEach(({ position, scale, material }, i) => {
      const life = (time * 0.11 + i / smoke.length) % 1;
      position.set(FIRE.x + life * life * 2.4 + Math.sin(time * 0.8 + i) * 0.1, 1.2 + life * 4, FIRE.z - 0.2);
      scale.setScalar(0.5 + life * 1.9);
      material.opacity = Math.sin(life * Math.PI) * mood.smoke;
    });
    sparks.forEach(({ position, scale, material }, i) => {
      const life = (time * 0.45 + i / sparks.length) % 1;
      position.set(FIRE.x + Math.sin(i * 2.4 + time * 1.3) * life * 0.8, 0.8 + life * 2.3, FIRE.z);
      scale.setScalar(0.12);
      material.opacity = 1 - life;
    });
    burst.forEach(({ position, scale, material }, i) => {
      const life = clamp(flare / (0.9 + (i % 5) * 0.22), 0, 1);
      const angle = i * 2.4;
      position.set(FIRE.x + Math.cos(angle) * life * (0.5 + (i % 4) * 0.35), 0.7 + life * (1.6 + (i % 6) * 0.4), FIRE.z + Math.sin(angle) * life * 0.8);
      scale.setScalar(0.17 * (1 - life * 0.5));
      material.opacity = 1 - life;
    });
    flies.forEach(({ position, scale, material }, i) => {
      position.set(-7 + (i * 5.3) % 14 + Math.sin(time * 0.35 + i * 2) * 0.9, 0.7 + (i % 5) * 0.42 + Math.sin(time * 0.6 + i) * 0.3, -1.5 + (i % 4) * 1.1);
      scale.setScalar(0.24);
      material.opacity = glowing * Math.max(0, Math.sin(time * 1.1 + i * 1.9));
    });
    log.visible = toss > 0;
    log.position.set(lerp(FIRE.x - 1.6, FIRE.x, toss), lerp(0.5, 0.35, toss) + Math.sin(toss * Math.PI) * 1.5, lerp(FIRE.z + 2.2, FIRE.z, toss));
    log.rotation.set(toss * 5, 0, 1.2 + toss * 2);
    door.color.set('#4a2f1d').lerp(LANTERN, lantern);
    cloth.emissiveIntensity = cloth.userData.dark * lantern * 0.32;
    pose(time, way, rest, leaving);
    renderer.render(scene, camera);
  }

  return { readSky, setDarkness, resize, render, locate };
}

/** Оживляє футер: малює лише тоді, коли його видно; сцена м'яко повертається за мишкою. */
export function startCamp(footer) {
  const canvas = footer.querySelector('canvas');
  const camp = createCamp(canvas);
  const root = document.documentElement;
  const dark = () => root.classList.contains('dark');
  const [night, dusk, words, fire, tent] = ['.footer-night', '.footer-dusk', '.container-site', '[data-camp-fire]', '[data-camp-tent]'].map((name) => footer.querySelector(name));

  // ---------- Вечір біля ватри: поліна ведуть від заходу сонця до зір і лиса, а без дров настає світанок ----------
  let logs = 0;
  let quiet = 0;
  let darkness = darknessAt(0, dark());
  const show = { heat: 1, flare: 9, toss: 0, flies: 0, lantern: 1, way: 0, rest: 0, leaving: false };
  const step = () => stepAfter(logs, dark());

  function land() {
    show.toss = 0;
    show.flare = 0;
    show.heat = Math.min(1.7, show.heat + 0.25);
    logs += 1;
  }
  fire.addEventListener('click', () => {
    if (show.toss) land(); // попереднє поліно ще летить
    show.toss = 0.01;
    quiet = 0;
  });
  tent.addEventListener('click', () => tent.setAttribute('aria-pressed', String(tent.getAttribute('aria-pressed') !== 'true')));

  function paintSky() {
    camp.setDarkness(darkness);
    const deep = dark() ? 0 : smoothstep(darkness, 0.25, 1);
    night.style.opacity = deep;
    dusk.style.opacity = dark() ? 0 : Math.min(1, darkness / 0.25) * (1 - deep);
    words.classList.toggle('dark', deep > 0.45);
  }

  function live(dt) {
    quiet += dt;
    if (logs && quiet > QUIET) logs = 0;
    if (show.toss) {
      show.toss += dt / 0.6;
      if (show.toss >= 1) land();
    }
    const near = (value, goal, seconds) => value + (goal - value) * (1 - Math.exp(-dt / seconds));
    const now = step();
    const goal = darknessAt(now, dark());
    if (darkness !== goal) {
      darkness = Math.abs(goal - darkness) < 0.002 ? goal : near(darkness, goal, goal < darkness ? 2.4 : 1.2);
      paintSky();
    }
    footer.classList.toggle('has-stars', now >= 3);
    show.flare += dt;
    show.heat = near(show.heat, 1, 25);
    show.flies = near(show.flies, now >= 3 ? 1 : 0, 1.5);
    show.lantern = near(show.lantern, tent.getAttribute('aria-pressed') === 'true' ? 1 : 0, 0.15);
    show.leaving = now < 4;
    show.rest = near(show.rest, show.way === 1 && !show.leaving ? 1 : 0, 0.5);
    if (!show.leaving || show.rest < 0.05) show.way = clamp(show.way + (show.leaving ? -dt : dt) / 5, 0, 1);
  }

  /** Кнопки стоять над ватрою й наметом, хоч як повернута камера. */
  function placeButtons() {
    const [fireX] = camp.locate(FIRE);
    const [tentX, tentY] = camp.locate(TENT);
    fire.style.transform = `translateX(calc(${fireX.toFixed(1)}px - 50%))`;
    tent.style.transform = `translate(calc(${tentX.toFixed(1)}px - 50%), calc(${tentY.toFixed(1)}px - 50%))`;
  }

  const theme = () => {
    darkness = darknessAt(step(), dark());
    camp.readSky();
    paintSky();
  };
  theme();
  new MutationObserver(theme).observe(root, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => camp.resize()).observe(canvas);
  camp.resize();

  const goal = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0 };
  footer.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const box = footer.getBoundingClientRect();
    goal.x = (event.clientX - box.left) / box.width - 0.5;
    goal.y = (event.clientY - box.top) / box.height - 0.5;
  });
  footer.addEventListener('pointerleave', () => { goal.x = goal.y = 0; });

  let frame = 0;
  let last = 0;
  function draw(now) {
    live(Math.min(0.1, (now - last) / 1000)); // поки футера не видно, вечір стоїть на місці
    last = now;
    pointer.x += (goal.x - pointer.x) * 0.05;
    pointer.y += (goal.y - pointer.y) * 0.05;
    camp.render(now / 1000, pointer, show);
    placeButtons();
    footer.classList.add('has-camp');
    frame = requestAnimationFrame(draw);
  }
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) frame = requestAnimationFrame(draw);
  }).observe(canvas);
  canvas.addEventListener('webglcontextlost', () => footer.classList.remove('has-camp'));
}
