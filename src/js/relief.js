// Сторінка маршруту: справжній рельєф довкола маршруту в 3D і стежка в кольорах її маркування.
// Висоти лежать у data/relief (їх готує scripts/make-relief.mjs). Модель крутиться мишкою, пальцем або кнопками.
import { hasFastWebGL } from './webgl.js';
import { el } from './data.js';

const LIFT = 1.4; // у стільки разів збільшено висоту — про це сказано в підписі
const WORLD = 100; // сторона моделі в одиницях сцени
const KM_LAT = 111.32;
// Колір маркування (з OpenStreetMap) → колір лінії й підпис у легенді
const MARKS = {
  red: ['#ff4b3e', 'Червоне маркування'],
  blue: ['#3d8bff', 'Синє маркування'],
  green: ['#35d46a', 'Зелене маркування'],
  yellow: ['#ffd21f', 'Жовте маркування'],
  orange: ['#ff9130', 'Помаранчеве маркування'],
  purple: ['#b46bff', 'Фіолетове маркування'],
  black: ['#111111', 'Чорне маркування'],
};
const UNMARKED = ['#ffffff', 'Дорога або стежка без маркування'];
const kmText = (km) => `${km.toLocaleString('uk', { maximumFractionDigits: 1 })} км`;

/** Точка на місцевості → частка моделі (0…1) із заходу на схід і з півночі на південь. */
export function placeOnModel({ lat, lng, half }, [pointLat, pointLng]) {
  const east = (pointLng - lng) * KM_LAT * Math.cos((lat * Math.PI) / 180);
  const north = (pointLat - lat) * KM_LAT;
  return [0.5 + east / (2 * half), 0.5 - north / (2 * half)];
}

/** Висота (м) у точці моделі: середнє зважене чотирьох сусідніх значень. */
export function heightOnModel(heights, size, [u, v]) {
  const x = Math.min(size - 1.001, Math.max(0, u * (size - 1)));
  const y = Math.min(size - 1.001, Math.max(0, v * (size - 1)));
  const [col, row] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - col, y - row];
  const at = (c, r) => heights[r * size + c];
  return (at(col, row) * (1 - fx) + at(col + 1, row) * fx) * (1 - fy) + (at(col, row + 1) * (1 - fx) + at(col + 1, row + 1) * fx) * fy;
}

/** Скільки кілометрів під яким маркуванням, у порядку появи на маршруті; клаптики до 100 м не рахуємо. */
export function markTotals(parts) {
  const totals = new Map();
  parts.forEach(({ mark, km }) => totals.set(mark, (totals.get(mark) || 0) + km));
  return [...totals].filter(([, km]) => km >= 0.1);
}

function showLegend(box, trail) {
  box.append(
    el('p', 'font-semibold', `Довжина лінії: ${kmText(trail.km)}${trail.oneWay ? ' в один бік' : ''}`),
    ...markTotals(trail.parts).map(([mark, km]) => {
      const [color, name] = MARKS[mark] || UNMARKED;
      const row = el('p', 'relief-mark', `${name}: ${kmText(km)}`);
      row.style.setProperty('--mark', color);
      return row;
    }),
  );
}

/** Показує секцію, лише якщо для маршруту є рельєф, а пристрій тягне 3D. */
export async function initRelief(route) {
  const section = document.getElementById('relief');
  if (!section || !hasFastWebGL()) return;
  try {
    const index = await fetch('data/relief/index.json').then((res) => res.json());
    const model = index[route.id];
    if (!model) return;
    section.hidden = false;
    // Важке (three.js і висоти) вантажимо, коли людина вже близько до секції
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      build(section, route, model).catch((error) => {
        console.warn('3D-рельєф не запустився:', error);
        section.hidden = true;
      });
    }, { rootMargin: '600px' });
    observer.observe(section);
  } catch (error) {
    console.warn('Немає даних рельєфу:', error);
  }
}

async function build(section, route, model) {
  const [THREE, trail, buffer] = await Promise.all([
    import('https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js'),
    fetch(`data/relief/${encodeURIComponent(route.id)}.json`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }),
    fetch(`data/relief/${encodeURIComponent(route.id)}.bin`).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    }),
  ]);
  const heights = new Int16Array(buffer);
  const { size, half, coords } = model;
  let low = Infinity;
  let high = -Infinity;
  heights.forEach((h) => { low = Math.min(low, h); high = Math.max(high, h); });
  const scale = (WORLD / (half * 2000)) * LIFT; // метри → одиниці сцени

  const stage = section.querySelector('[data-relief-stage]');
  const canvas = stage.querySelector('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 600);
  scene.add(new THREE.HemisphereLight('#cfe3ea', '#3c4a38', 1.1));
  const sun = new THREE.DirectionalLight('#ffe0b0', 2.9);
  sun.position.set(-0.8, 0.55, -0.45);
  scene.add(sun);

  // ---------- Поверхня: крайній ряд опущено вниз, тож модель виглядає як вирізаний блок ----------
  const side = size + 2;
  const geometry = new THREE.PlaneGeometry(WORLD, WORLD, side - 1, side - 1).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  // Приблизні висотні пояси Карпат, м
  const bands = [[300, '#8fa866'], [650, '#4f7a48'], [1000, '#2f5f40'], [1350, '#3d6b43'], [1550, '#93a05a'], [1800, '#b3aa74'], [2061, '#c9c6ba']]
    .map(([at, value]) => [at, new THREE.Color(value)]);
  const soil = new THREE.Color('#33291f');
  for (let i = 0; i < position.count; i += 1) {
    const row = Math.floor(i / side);
    const col = i % side;
    const edge = row === 0 || col === 0 || row === side - 1 || col === side - 1;
    const c = Math.min(size - 1, Math.max(0, col - 1));
    const r = Math.min(size - 1, Math.max(0, row - 1));
    const h = heights[r * size + c];
    position.setXYZ(i, (c / (size - 1) - 0.5) * WORLD, edge ? -5 : (h - low) * scale, (r / (size - 1) - 0.5) * WORLD);
    const next = Math.max(1, bands.findIndex(([at]) => at >= h));
    const [from, a] = bands[next - 1];
    const [to, b] = bands[next];
    color.lerpColors(a, b, Math.min(1, Math.max(0, (h - from) / (to - from))));
    (edge ? soil : color).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true })));

  // ---------- Стежка: кольорова лінія з білою облямівкою, як знак на дереві ----------
  const onGround = (point, lift) => {
    const uv = placeOnModel(model, point);
    return new THREE.Vector3((uv[0] - 0.5) * WORLD, (heightOnModel(heights, size, uv) - low) * scale + lift, (uv[1] - 0.5) * WORLD);
  };
  function ribbon(line, radius, lift, tint) {
    // Точки через кожні пів одиниці, щоб лінія лягала на схил, а не різала його
    const points = line.flatMap((point, i) => {
      if (!i) return [onGround(point, lift)];
      const before = line[i - 1];
      const count = Math.max(1, Math.ceil(onGround(before, 0).distanceTo(onGround(point, 0)) / 0.5));
      return Array.from({ length: count }, (_, k) => onGround(before.map((value, axis) => value + ((point[axis] - value) * (k + 1)) / count), lift));
    });
    if (points.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(points);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, points.length * 2, radius, 5), new THREE.MeshBasicMaterial({ color: tint })));
  }
  trail.parts.forEach(({ mark, line }) => {
    ribbon(line, mark ? 0.3 : 0.2, 0.25, '#ffffff');
    if (mark) ribbon(line, 0.24, 0.42, MARKS[mark][0]);
  });
  showLegend(section.querySelector('[data-relief-trail]'), trail);

  // ---------- Мітки: старт, вершина, фініш ----------
  const start = route.start.replace(/\s*\(.*\)/, '');
  const pins = [
    [coords.start, `Старт: ${start}`],
    [coords.peak, coords.peakName],
    ...(coords.end ? [[coords.end, coords.endName]] : []),
  ].map(([point, text], i) => {
    const uv = placeOnModel(model, point);
    const ground = (heightOnModel(heights, size, uv) - low) * scale;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 7), new THREE.MeshBasicMaterial({ color: i === 1 ? '#ffb84d' : '#ffffff' }));
    stem.position.set((uv[0] - 0.5) * WORLD, ground + 3.5, (uv[1] - 0.5) * WORLD);
    scene.add(stem);
    const label = el('span', `relief-label${i === 1 ? ' is-peak' : ''}`, text);
    stage.append(label);
    return { label, tip: stem.position.clone().setY(ground + 7) };
  });

  // ---------- Камера обертається навколо моделі ----------
  const center = new THREE.Vector3(0, ((high - low) * scale) / 3, 0);
  let angle = 0.7;
  let tilt = 0.5;
  let goal = angle;
  const point = new THREE.Vector3();
  function draw() {
    const { clientWidth: width, clientHeight: height } = stage;
    const distance = Math.max(160, (215 * height) / width); // на вузькому екрані відходимо, щоб модель вмістилася
    camera.position.set(Math.sin(angle) * Math.cos(tilt) * distance, Math.sin(tilt) * distance, Math.cos(angle) * Math.cos(tilt) * distance).add(center);
    camera.lookAt(center);
    renderer.render(scene, camera);
    pins.forEach(({ label, tip }) => {
      point.copy(tip).project(camera);
      label.style.transform = `translate(-50%, -100%) translate(${((point.x + 1) / 2) * width}px, ${((1 - point.y) / 2) * height}px)`;
    });
  }
  new ResizeObserver(() => {
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    camera.aspect = stage.clientWidth / stage.clientHeight;
    // Модель трохи нижче центра, щоб заголовок угорі лишався вільним
    camera.setViewOffset(stage.clientWidth, stage.clientHeight, 0, -stage.clientHeight * 0.09, stage.clientWidth, stage.clientHeight);
    draw();
  }).observe(stage);

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let touched = calm; // сама модель обертається, лише доки її не взяли в руки
  let drag = null;
  canvas.addEventListener('pointerdown', (event) => {
    drag = [event.clientX, event.clientY];
    touched = true;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    goal -= (event.clientX - drag[0]) * 0.006;
    tilt = Math.min(1.25, Math.max(0.2, tilt + (event.clientY - drag[1]) * 0.004));
    drag = [event.clientX, event.clientY];
  });
  ['pointerup', 'pointercancel'].forEach((type) => canvas.addEventListener(type, () => { drag = null; }));
  section.querySelectorAll('[data-relief-turn]').forEach((button) => button.addEventListener('click', () => {
    touched = true;
    goal += Number(button.dataset.reliefTurn) * (Math.PI / 4);
  }));

  let frame = 0;
  let last = 0;
  function loop(now) {
    const step = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!touched) goal += step * 0.12;
    angle += (goal - angle) * (calm ? 1 : 1 - Math.exp(-step * 8));
    draw();
    frame = requestAnimationFrame(loop);
  }
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }).observe(stage);
  stage.classList.add('is-ready');
}
