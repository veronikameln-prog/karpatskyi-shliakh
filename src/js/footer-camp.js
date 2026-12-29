// 3D-табір у футері: намет, ватра, ліс і хребти. Тло прозоре — небо малює CSS (.site-footer), тож сцена пасує обом темам.
// Модуль вантажиться окремо (import() у site.js), коли людина догортала до футера. Нерухомий кадр знімає scripts/make-posters.mjs.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';
import { makeFox, turned } from './camp-fox.js';
import { softDot } from './soft-dot.js';
import { darknessAt, QUIET, stepAfter } from './evening.js';

const MOODS = {
  day: { sky: '#f4fbff', ground: '#6d8060', ambient: 1.9, sun: '#ffe2b4', power: 2.7, disc: '#ffe9b0', halo: '#ffdf9e', haze: 0.45, fire: 9, glow: 0.18, smoke: 0.34 },
  dusk: { sky: '#ffd3b8', ground: '#5b5a48', ambient: 1.45, sun: '#ff9858', power: 2.4, disc: '#ffb45e', halo: '#ff8f4a', haze: 0.75, fire: 20, glow: 0.34, smoke: 0.26 },
  night: { sky: '#8fb0c4', ground: '#15221f', ambient: 0.85, sun: '#b5cdf0', power: 0.8, disc: '#f4f3e6', halo: '#b9cfe0', haze: 0.28, fire: 42, glow: 0.55, smoke: 0.16 },
};
const FIRE = new THREE.Vector3(1.4, 0, 1);
const TENT = new THREE.Vector3(-2.4, 1, 0);
/** Поліна на землі: [x, z, поворот]. Відстань між ними — щоб на телефоні влучити пальцем. */
const LOGS = [[-3, 2.4, 0.35], [-1.5, 3, -0.3], [-0.1, 2.5, 0.6], [3.4, 2.9, -0.45], [1.5, 3.5, 0.15], [-4.4, 1.3, -0.5], [4.5, 1.4, 0.5]];
const LANTERN = new THREE.Color('#ffd98a');
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Стале «випадкове» число: табір однаковий щоразу, і кадр-заставка збігається зі сценою. */
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const matte = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const soft = (color) => new THREE.MeshLambertMaterial({ color });

/** Поліно: темна кора й світлі зрізи. */
const timber = (radius, length) => [new THREE.CylinderGeometry(radius, radius, length, 20), [soft('#7a5238'), soft('#d9b07c'), soft('#d9b07c')]];

/** Коробка з округлими ребрами. */
function pillow(width, height, depth, round) {
  const [x, y, r] = [width / 2 - round, height / 2 - round, round / 2];
  const shape = new THREE.Shape();
  shape.absarc(x, y, r, 0, Math.PI / 2).absarc(-x, y, r, Math.PI / 2, Math.PI).absarc(-x, -y, r, Math.PI, Math.PI * 1.5).absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  return new THREE.ExtrudeGeometry(shape, { depth: depth - round, bevelSize: r, bevelThickness: r, bevelSegments: 4, curveSegments: 6 }).translate(0, 0, (round - depth) / 2);
}

function add(parent, geometry, material, [x, y, z], [rx, ry, rz] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Висота галявини в точці; біля намету рівно. */
const ground = (x, z) => Math.min(1, Math.hypot(x, z) / 8) * (Math.sin(x * 0.35 + z * 0.2) * 0.25 + Math.sin(x * 0.13 - z * 0.3 + 2) * 0.4);

function meadow() {
  const geometry = new THREE.PlaneGeometry(110, 26, 130, 30).rotateX(-Math.PI / 2);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, ground(x, z) + random() * 0.05 - 0.03);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, soft('#648f4e'));
  mesh.receiveShadow = true;
  return mesh;
}

function ridge(z, base, height, stretch, color) {
  const shape = new THREE.Shape();
  shape.moveTo(-70, -8);
  for (let x = -70; x <= 70; x += 0.25) {
    shape.lineTo(x, base + height * (Math.abs(Math.sin(x * 0.17 * stretch + z)) + Math.abs(Math.sin(x * 0.41 * stretch + z * 2)) * 0.45 + Math.sin(x * 1.3 + z) * 0.03));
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
  // Ярус гілля: м'яко розходиться донизу й закруглюється під край
  const tier = (radius, height) => turned([[radius * 0.55, 0.05], [radius * 0.97, 0], [radius * 0.66, height * 0.27], [radius * 0.3, height * 0.62], [0, height]], 16, 12);
  const group = new THREE.Group();
  const spot = new THREE.Object3D();
  const tint = new THREE.Color();
  [
    [new THREE.CylinderGeometry(0.08, 0.11, 0.5, 10).translate(0, 0.1, 0), '#5a4030'],
    [tier(0.68, 0.95).translate(0, 0.14, 0), '#2f6349'],
    [tier(0.55, 0.85).translate(0, 0.58, 0), '#326a4c'],
    [tier(0.41, 0.75).translate(0, 0.99, 0), '#367251'],
    [tier(0.27, 0.68).translate(0, 1.36, 0), '#3b7a57'],
  ].forEach(([geometry, color]) => {
    const trees = new THREE.InstancedMesh(geometry, soft('#ffffff'), places.length);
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

/** Смугастий плед: тканину малюємо на полотні. */
function rug() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.fillStyle = '#b8443a';
  context.fillRect(0, 0, 256, 128);
  [[14, 10, '#f3e3c4'], [32, 5, '#2f5d62'], [214, 5, '#2f5d62'], [232, 10, '#f3e3c4']].forEach(([x, width, color]) => { context.fillStyle = color; context.fillRect(x, 0, width, 128); });
  context.fillStyle = '#f3e3c4';
  for (let x = 58; x < 200; x += 24) { // ромби посередині, як на ліжниках
    context.beginPath();
    context.moveTo(x, 64);
    context.lineTo(x + 10, 44);
    context.lineTo(x + 20, 64);
    context.lineTo(x + 10, 84);
    context.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.88, 24, 12).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map }));
  const place = [FIRE.x + 0.15, FIRE.z + 1.42, 0.1];
  const { position } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i += 1) { // лягає по землі
    const [x, z] = [position.getX(i), position.getZ(i)];
    position.setXYZ(i, place[0] + x * Math.cos(place[2]) + z * Math.sin(place[2]), 0, place[1] + z * Math.cos(place[2]) - x * Math.sin(place[2]));
    position.setY(i, ground(position.getX(i), position.getZ(i)) + 0.05);
  }
  mesh.geometry.computeVertexNormals();
  mesh.receiveShadow = true;
  return mesh;
}

/** Розкладний туристичний стілець: каркас і натягнута тканина. */
function chair() {
  const group = new THREE.Group();
  const metal = soft('#4b5558');
  const fabric = new THREE.MeshLambertMaterial({ color: '#2f7d86', side: THREE.DoubleSide });
  const rod = (from, to) => {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const mesh = add(group, new THREE.CylinderGeometry(0.022, 0.022, a.distanceTo(b), 10), metal, a.clone().lerp(b, 0.5).toArray());
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
  };
  [-0.36, 0.36].forEach((x) => {
    rod([x, 0, 0.3], [x, 0.46, -0.26]);
    rod([x, 0, -0.32], [x, 0.44, 0.3]);
    rod([x, 0.4, -0.22], [x, 1.08, -0.42]);
  });
  // Тканина провисає посередині
  const cloth = (width, length) => {
    const geometry = new THREE.PlaneGeometry(width, length, 14, 6);
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i += 1) position.setZ(i, -0.07 * (1 - (position.getX(i) / width * 2) ** 2));
    geometry.computeVertexNormals();
    return geometry;
  };
  add(group, cloth(0.74, 0.58), fabric, [0, 0.45, 0.02], [-Math.PI / 2, 0, 0]);
  add(group, cloth(0.74, 0.5), fabric, [0, 0.83, -0.35], [-0.28, 0, 0]);
  return group;
}

function camp() {
  const group = new THREE.Group();
  const wood = soft('#7a5238');
  const stone = soft('#8f918a');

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
    [-1.4, 1.4].forEach((z) => add(tent, new THREE.CylinderGeometry(0.03, 0.03, 0.4, 10), wood, [side * 1.75, 0.12, z], [0, 0, side * 0.4]));
  });
  group.add(tent);

  // Рюкзак біля намету
  const pack = new THREE.Group();
  pack.position.set(-0.75, 0, 0.75);
  pack.rotation.set(-0.12, 0.5, 0);
  add(pack, pillow(0.55, 0.8, 0.36, 0.2), soft('#2f7d86'), [0, 0.42, 0]);
  add(pack, pillow(0.42, 0.34, 0.16, 0.1), soft('#25646c'), [0, 0.3, 0.24]);
  add(pack, new THREE.CapsuleGeometry(0.13, 0.5, 6, 18), soft('#e3c26a'), [0, 0.93, 0], [0, 0, Math.PI / 2]);
  group.add(pack);

  // Кострище: камені й дрова. Довкола — плед і стілець: на відміну від полін, їх у вогонь не кинеш
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2;
    add(group, new THREE.SphereGeometry(0.17 + (i % 3) * 0.03, 18, 14).scale(1, 0.72, 0.85), stone, [FIRE.x + Math.cos(angle) * 0.68, 0.06, FIRE.z + Math.sin(angle) * 0.68], [0, i, 0.15]);
  }
  for (let i = 0; i < 5; i += 1) add(group, ...timber(0.07, 1), [FIRE.x, 0.18, FIRE.z], [0, i * 1.25, 1.25]);
  const seat = chair();
  seat.position.set(FIRE.x + 2.95, ground(FIRE.x + 2.95, FIRE.z - 0.85) + 0.02, FIRE.z - 0.85);
  seat.rotation.y = -0.95;
  group.add(rug(), seat);
  return group;
}

export function createCamp(canvas) {
  seed = 11;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio, 1.5), 2));
  renderer.debug.checkShaderErrors = false; // перевірка змушує чекати на відеокарту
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
  sun.shadow.mapSize.set(4096, 2048);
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
  scene.add(fox);

  const dot = softDot([[0, 1], [0.5, 0.4], [1, 0]]); // дим, іскри, сяйво й тіні
  /** М'яка тінь під тим, що рухається: справжня карта тіней нерухома. */
  const shade = (width, depth) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: dot, color: '#0c1a0c', transparent: true, depthWrite: false }));
    scene.add(mesh);
    return mesh;
  };
  const foxShade = shade(2.1, 1.3);
  const logs = LOGS.map(([x, z, turn]) => {
    const mesh = add(scene, ...timber(0.13, 0.95), [x, ground(x, z) + 0.12, z], [0, turn, Math.PI / 2]);
    mesh.castShadow = false;
    return { mesh, home: mesh.position.clone(), turn, shade: shade(1.35, 0.6) };
  });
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

  const flames = [['#ff7a1f', 0.36, 1.35, 0], ['#ff9a26', 0.25, 1, 0.16], ['#ffb93a', 0.22, 0.88, -0.14], ['#ffe99a', 0.13, 0.55, 0]].map(([color, radius, height, shift], i) => {
    const flame = add(scene, turned([[0, 0], [radius * 0.85, height * 0.12], [radius * 0.9, height * 0.32], [radius * 0.42, height * 0.68], [0, height]], 20, 20), new THREE.MeshBasicMaterial({ color, fog: false }), [FIRE.x + shift, 0.16, FIRE.z + i * 0.07]);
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

  let width = 1;
  let height = 1; // розмір пам'ятаємо: читати його в кожному кадрі змушує браузер наново рахувати розкладку
  function resize() {
    [width, height] = [canvas.clientWidth, canvas.clientHeight];
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /** Де на полотні точка сцени, у пікселях CSS. */
  const spot = new THREE.Vector3();
  function locate(point) {
    spot.copy(point).project(camera);
    return [(spot.x + 1) / 2 * width, (1 - spot.y) / 2 * height];
  }

  /** Навпаки: точка сцени під курсором, на площині перед самою ватрою. */
  function aim(x, y) {
    spot.set(x / width * 2 - 1, 1 - y / height * 2, 0.5).unproject(camera).sub(camera.position);
    return spot.multiplyScalar((FIRE.z + 0.6 - camera.position.z) / spot.z).add(camera.position);
  }

  /** time — секунди; pointer.x / pointer.y — від −0,5 до 0,5.
      show — вечір біля ватри: heat — сила вогню, flare — секунди від спалаху, eager — поліно вже над вогнем, flies, lantern, way, rest, leaving. */
  function render(time, pointer, { heat = 1, flare = 9, eager = 0, flies: glowing = 0, lantern = 1, way = 0, rest = 0, leaving = 0 } = {}) {
    const flash = Math.exp(-flare * 2.2);
    const size = heat + flash * 0.9 + eager * 0.25;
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
    logs.forEach(({ mesh, shade: under }) => {
      const floor = ground(mesh.position.x, mesh.position.z);
      const height = Math.max(0, mesh.position.y - floor - 0.12);
      under.visible = mesh.visible;
      under.position.set(mesh.position.x, floor + 0.05, mesh.position.z);
      under.rotation.y = mesh.rotation.y;
      under.material.opacity = 0.55 * mesh.scale.x / (1 + height * 2.5);
    });
    door.color.set('#4a2f1d').lerp(LANTERN, lantern);
    cloth.emissiveIntensity = cloth.userData.dark * lantern * 0.32;
    pose(time, way, rest, leaving);
    foxShade.visible = fox.visible;
    fox.position.y = ground(fox.position.x, fox.position.z);
    foxShade.position.set(fox.position.x, fox.position.y + 0.05, fox.position.z);
    foxShade.material.opacity = 0.5;
    renderer.render(scene, camera);
  }

  /** Шейдери готуються у фоні: без цього перший кадр завмирав би разом зі сторінкою. */
  const ready = () => renderer.compileAsync(scene, camera);

  const redrawShadows = () => { renderer.shadowMap.needsUpdate = true; };

  return { readSky, setDarkness, resize, render, locate, aim, logs, fox, ready, redrawShadows };
}

/** Оживляє футер: малює лише тоді, коли його видно; сцена м'яко повертається за мишкою. */
export async function startCamp(footer) {
  const canvas = footer.querySelector('canvas');
  const camp = createCamp(canvas);
  const root = document.documentElement;
  const dark = () => root.classList.contains('dark');
  const [night, dusk, words, hintArt, tent] = ['.footer-night', '.footer-dusk', '.container-site', '.camp-hint', '[data-camp-tent]'].map((name) => footer.querySelector(name));

  // ---------- Вечір біля ватри: поліна ведуть від заходу сонця до зір і лиса, а без дров настає світанок ----------
  let logs = 0;
  let quiet = 0;
  let darkness = darknessAt(0, dark());
  const show = { heat: 1, flare: 9, eager: 0, flies: 0, lantern: 1, way: 0, rest: 0, leaving: 0 };
  const step = () => stepAfter(logs, dark());

  // Над кожним поліном лежить прозора кнопка: її тягнуть мишкою чи пальцем, а натиснуте чи обране з клавіатури поліно летить саме
  let held = null;
  const cursor = { x: 0, y: 0 };
  const pieces = camp.logs.map((log, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'camp-log';
    button.setAttribute('aria-label', 'Підкинути поліно у вогонь');
    tent.before(button);
    const piece = { ...log, button, state: 'ground', fly: 0, from: new THREE.Vector3(), sway: i };
    let start = null;
    let dragged = false;
    const follow = (event) => {
      const box = canvas.getBoundingClientRect();
      cursor.x = event.clientX - box.left;
      cursor.y = event.clientY - box.top;
    };
    button.addEventListener('pointerdown', (event) => {
      if (event.button || held || piece.state !== 'ground') return;
      button.setPointerCapture(event.pointerId);
      start = [event.clientX, event.clientY];
      dragged = false;
      follow(event);
    });
    button.addEventListener('pointermove', (event) => {
      if (!start) return;
      follow(event);
      if (!dragged && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 6) {
        dragged = true;
        held = piece;
        piece.state = 'held';
        footer.classList.add('is-dragging');
      }
    });
    const drop = (event) => {
      if (!start) return;
      start = null;
      if (held !== piece) return;
      held = null;
      footer.classList.remove('is-dragging');
      if (event.type === 'pointerup' && overFire()) toss(piece);
      else piece.state = 'ground'; // не влучили — поліно котиться на своє місце
    };
    button.addEventListener('pointerup', drop);
    button.addEventListener('pointercancel', drop);
    button.addEventListener('click', () => {
      if (!dragged && piece.state === 'ground') toss(piece);
      dragged = false;
    });
    return piece;
  });

  const overFire = () => {
    const point = camp.aim(cursor.x, cursor.y);
    return Math.hypot(point.x - FIRE.x, (point.y - 0.8) * 0.7) < 1.3;
  };

  function toss(piece) {
    piece.state = 'fly';
    piece.fly = 0;
    piece.from.copy(piece.mesh.position);
    quiet = 0;
  }

  function land(piece) {
    piece.state = 'burnt';
    piece.mesh.visible = false;
    if (document.activeElement === piece.button) pieces.find(({ state }) => state === 'ground')?.button.focus({ preventScroll: true });
    piece.button.hidden = true;
    show.flare = 0;
    show.heat = Math.min(1.7, show.heat + 0.25);
    logs += 1;
  }

  function dawn() {
    logs = 0;
    pieces.filter(({ state }) => state === 'burnt').forEach((piece) => {
      piece.state = 'ground';
      piece.button.hidden = false;
      piece.mesh.visible = true;
      piece.mesh.position.copy(piece.home);
      piece.mesh.rotation.set(0, piece.turn, Math.PI / 2);
      piece.mesh.scale.setScalar(0.01);
    });
  }

  function movePieces(dt, time) {
    const ease = (seconds) => 1 - Math.exp(-dt / seconds);
    pieces.forEach((piece) => {
      const { mesh, home, turn, button, state } = piece;
      if (state === 'fly') {
        piece.fly += dt / 0.5;
        const t = Math.min(1, piece.fly);
        mesh.position.lerpVectors(piece.from, FIRE, t);
        mesh.position.y += 0.3 * t + Math.sin(t * Math.PI) * 0.9;
        mesh.rotation.x += dt * 5;
        if (t === 1) land(piece);
      } else if (state === 'held') {
        const point = camp.aim(cursor.x, cursor.y);
        point.y = Math.max(0.25, point.y);
        mesh.position.lerp(point, ease(0.05));
        mesh.rotation.y += (0.2 - mesh.rotation.y) * ease(0.12);
        mesh.rotation.z = Math.PI / 2 + Math.sin(time * 4 + piece.sway) * 0.08;
      } else if (state === 'ground') {
        const lift = button.matches(':hover, :focus-visible') ? 0.12 : 0;
        spot.copy(home).setY(home.y + lift);
        if (piece === lured) onArc(lure, spot);
        mesh.position.lerp(spot, ease(hint > 2.4 ? 0.3 : 0.14));
        mesh.rotation.y += (turn - mesh.rotation.y) * ease(0.14);
        mesh.rotation.z += (Math.PI / 2 - mesh.rotation.z) * ease(0.14);
        mesh.scale.setScalar(mesh.scale.x + (1 - mesh.scale.x) * ease(0.6));
      }
    });
    show.eager += ((held && overFire() ? 1 : 0) - show.eager) * ease(0.12);
  }
  const spot = new THREE.Vector3();

  // Підказка: поліно саме піднімається й тягнеться до вогню, а намальована рука-курсор несе його.
  // Зникає, щойно людина спробувала сама
  const lured = pieces[1];
  const touch = hintArt.firstElementChild;
  let hint = 0;
  let lure = 0;
  /** Точка дуги від поліна (0) до вогню (1). */
  function onArc(t, point) {
    point.lerpVectors(lured.home, FIRE, t);
    point.y += 0.7 * t + Math.sin(t * Math.PI) * 0.7;
    return point;
  }
  function showHint(dt) {
    const busy = logs || held || pieces.some(({ state, button }) => state === 'fly' || button.matches(':hover, :focus-visible'));
    hint = busy ? -1.5 : (hint + dt) % 5.5;
    lure = hint > 2.6 ? 0 : 0.72 * smoothstep(hint, 0.8, 2.2);
    hintArt.style.opacity = smoothstep(hint, 0, 0.4) * (1 - smoothstep(hint, 2.3, 2.6));
    const [x, y] = camp.locate(lured.mesh.position);
    touch.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(2.1 - 0.3 * smoothstep(hint, 0.4, 0.8)).toFixed(3)}) translate(-10.75 -3)`);
  }

  // Лиса у вогонь не кинеш: хто спробує його потягти, побачить над ним «No :(», а сам лис стоїть, де стояв
  const refusal = document.createElement('span');
  refusal.className = 'camp-no';
  refusal.setAttribute('aria-hidden', 'true');
  refusal.textContent = 'No :(';
  tent.before(refusal);
  let grab = null;
  let sulk = 0; // скільки секунд ще видно відповідь
  const above = (height) => camp.locate(spot.copy(camp.fox.position).setY(camp.fox.position.y + height));
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button || !camp.fox.visible) return;
    const box = canvas.getBoundingClientRect();
    const [x, feet] = above(0);
    const [, ears] = above(1.5);
    const [side, up] = [Math.abs(event.clientX - box.left - x), event.clientY - box.top];
    if (side < (feet - ears) * 0.75 && up > ears && up < feet + 6) grab = [event.clientX, event.clientY];
  });
  addEventListener('pointermove', (event) => {
    if (grab && Math.hypot(event.clientX - grab[0], event.clientY - grab[1]) > 6) sulk = 1.6;
  });
  ['pointerup', 'pointercancel'].forEach((type) => addEventListener(type, () => { grab = null; }));
  function showRefusal(dt) {
    sulk = camp.fox.visible ? Math.max(0, sulk - dt) : 0;
    refusal.classList.toggle('is-on', sulk > 0);
    if (!sulk) return;
    const [x, y] = above(1.6);
    refusal.style.left = `${x.toFixed(1)}px`;
    refusal.style.top = `${y.toFixed(1)}px`;
  }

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
    if (logs && !held && quiet > QUIET) dawn();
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
    const leave = now < 4;
    show.leaving = show.way && near(show.leaving, leave ? 1 : 0, 0.25); // з лісу виходить уже мордочкою до ватри
    show.rest = clamp(show.rest + (show.way === 1 && !leave ? dt : -dt) / 1.3, 0, 1);
    if (!leave || !show.rest) show.way = clamp(show.way + (leave ? -dt : dt) / 7.5, 0, 1);
  }

  /** Кнопки стоять над поліном і наметом, хоч як повернута камера. */
  function placeButtons() {
    const place = (button, point) => {
      const [x, y] = camp.locate(point);
      button.style.transform = `translate(calc(${x.toFixed(1)}px - 50%), calc(${y.toFixed(1)}px - 50%))`;
    };
    place(tent, TENT);
    pieces.forEach(({ button, mesh }) => place(button, mesh.position));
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
  await camp.ready();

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
  let lost = canvas.getContext('webgl2')?.isContextLost() ?? false; // відеокарта забрала сцену: до повернення стоїть нерухомий кадр
  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (lost) return;
    const dt = Math.min(0.1, (now - last) / 1000); // поки футера не видно, вечір стоїть на місці
    live(dt);
    movePieces(dt, now / 1000);
    last = now;
    const follow = 1 - Math.exp(-dt * 3); // за часом, а не за кадрами: на екрані 144 Гц табір повертається так само м'яко
    pointer.x += (goal.x - pointer.x) * follow;
    pointer.y += (goal.y - pointer.y) * follow;
    camp.render(now / 1000, pointer, show);
    placeButtons();
    showHint(dt);
    showRefusal(dt);
    footer.classList.add('has-camp');
  }
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) frame = requestAnimationFrame(draw);
  }).observe(canvas);
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    footer.classList.remove('has-camp');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    camp.redrawShadows();
  });
}
