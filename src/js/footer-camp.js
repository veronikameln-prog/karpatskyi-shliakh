// 3D-табір у футері: намет, ватра, ліс і хребти. Тло прозоре — небо малює CSS (.site-footer), тож сцена пасує обом темам.
// Модуль вантажиться окремо (import() у site.js), коли людина догортала до футера. Нерухомий кадр знімає scripts/make-posters.mjs.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const MOODS = {
  day: { sky: '#f4fbff', ground: '#6d8060', ambient: 1.9, sun: '#ffe2b4', power: 2.7, disc: '#ffe9b0', halo: '#ffdf9e', haze: 0.45, fire: 9, glow: 0.18, smoke: 0.34 },
  night: { sky: '#8fb0c4', ground: '#15221f', ambient: 0.85, sun: '#b5cdf0', power: 0.8, disc: '#f4f3e6', halo: '#b9cfe0', haze: 0.28, fire: 42, glow: 0.55, smoke: 0.16 },
};
const FIRE = new THREE.Vector3(1.4, 0, 1);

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
  add(tent, new THREE.ExtrudeGeometry(slope, { depth: 3, bevelEnabled: false }), matte('#e8873a'), [0, 0, -1.5]);
  // Відкритий вхід: усередині світиться ліхтар, а поли відгорнуті
  const door = new THREE.Shape([[-0.62, 0], [0, 1.5], [0.62, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  add(tent, new THREE.ShapeGeometry(door), new THREE.MeshBasicMaterial({ color: '#ffd98a' }), [0, 0, 1.52]).castShadow = false;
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
  scene.add(ambient, sun, lamp, meadow(), ridge(-15, 0, 3, 0.9, '#4a7a62'), ridge(-24, 0.6, 5, 0.7, '#6d9a8a'), forest(), camp());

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

  let mood = MOODS.day;
  /** Кольори світла для теми; серпанок бере колір неба з CSS, тож нова палітра сайту не потребує змін тут. */
  function setNight(night) {
    mood = night ? MOODS.night : MOODS.day;
    ambient.color.set(mood.sky);
    ambient.groundColor.set(mood.ground);
    ambient.intensity = mood.ambient;
    sun.color.set(mood.sun);
    sun.intensity = mood.power;
    disc.material.color.set(mood.disc);
    halo.material.color.set(mood.halo);
    halo.material.opacity = mood.haze;
    const sky = getComputedStyle(document.documentElement).getPropertyValue('--footer-sky').trim().split(/\s+/);
    scene.fog.color.set(`rgb(${sky.join(',')})`);
    renderer.shadowMap.needsUpdate = true;
  }

  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  }

  /** time — секунди; pointer.x / pointer.y — від −0,5 до 0,5. */
  function render(time, pointer) {
    camera.position.set(pointer.x * 4, 3.5 - pointer.y * 1.4, 13);
    camera.lookAt(target);
    flames.forEach((flame, i) => {
      flame.scale.set(1 + Math.sin(time * 9 + i) * 0.12, 1 + Math.sin(time * 11 + i * 2) * 0.2, 1);
      flame.rotation.z = Math.sin(time * 5 + i * 1.7) * 0.09;
    });
    lamp.intensity = mood.fire * (1 + Math.sin(time * 13) * 0.09 + Math.sin(time * 7.3) * 0.09);
    glow.material.opacity = mood.glow * (1 + Math.sin(time * 10) * 0.08);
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
    renderer.render(scene, camera);
  }

  return { setNight, resize, render };
}

/** Оживляє футер: малює лише тоді, коли його видно; сцена м'яко повертається за мишкою. */
export function startCamp(footer) {
  const canvas = footer.querySelector('canvas');
  const camp = createCamp(canvas);
  const root = document.documentElement;
  const theme = () => camp.setNight(root.classList.contains('dark'));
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
  function draw(now) {
    pointer.x += (goal.x - pointer.x) * 0.05;
    pointer.y += (goal.y - pointer.y) * 0.05;
    camp.render(now / 1000, pointer);
    footer.classList.add('has-camp');
    frame = requestAnimationFrame(draw);
  }
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) frame = requestAnimationFrame(draw);
  }).observe(canvas);
  canvas.addEventListener('webglcontextlost', () => footer.classList.remove('has-camp'));
}
