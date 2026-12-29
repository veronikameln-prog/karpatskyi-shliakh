// Лисеня з футера: виходить з лісу, підходить до ватри й сідає грітися. Сцена — footer-camp.js.
// Тіло — суцільна шкура, натягнута на вигнуту лінію: лисеня сідає, бо гнеться сама лінія, а не повертаються деталі.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const FROM = new THREE.Vector3(10.95, 0, -1.85); // за великою смерекою: з'являється з-за неї, а не з повітря
const TO = new THREE.Vector3(3.3, 0, -0.45); // ніс не дістає до вогню
const HEADING = Math.atan2(FROM.z - TO.z, TO.x - FROM.x); // від лісу до ватри
const FACING = -2.4; // сидячи: між вогнем і глядачем
const THICK = 1.06;
const TALL = 0.78; // короткі лапки
const { lerp, smoothstep } = THREE.MathUtils;

/** Гладка фігура обертання навколо осі y за кількома точками [радіус, висота]. */
export function turned(points, segments = 20, steps = 16) {
  const curve = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.LatheGeometry(curve.getPoints(steps).map((p) => p.setX(Math.max(0, p.x))), segments);
}

// Лінії частин тіла, стоячи й сидячи. Точка: [x, y, z, піввисота, півширина]; лисеня дивиться вздовж +x
const BODY = {
  stand: [[-0.37, 0.5, 0, 0.012, 0.012], [-0.33, 0.505, 0, 0.09, 0.08], [-0.2, 0.52, 0, 0.122, 0.1], [0, 0.505, 0, 0.102, 0.088], [0.17, 0.495, 0, 0.135, 0.1], [0.29, 0.55, 0, 0.128, 0.092], [0.37, 0.66, 0, 0.095, 0.08], [0.42, 0.77, 0, 0.078, 0.076], [0.44, 0.83, 0, 0.03, 0.03]],
  sit: [[-0.26, 0.07, 0, 0.012, 0.012], [-0.23, 0.12, 0, 0.115, 0.12], [-0.16, 0.22, 0, 0.145, 0.14], [-0.06, 0.36, 0, 0.13, 0.115], [0.03, 0.46, 0, 0.135, 0.112], [0.09, 0.545, 0, 0.125, 0.1], [0.125, 0.62, 0, 0.1, 0.09], [0.145, 0.685, 0, 0.085, 0.082], [0.155, 0.73, 0, 0.03, 0.03]],
};
const TAIL = {
  stand: [[-0.31, 0.53, 0, 0.03, 0.03], [-0.42, 0.51, 0, 0.042, 0.04], [-0.57, 0.45, 0, 0.078, 0.072], [-0.73, 0.4, 0, 0.098, 0.088], [-0.89, 0.39, 0, 0.076, 0.07], [-1.04, 0.42, 0, 0.006, 0.006]],
  sit: [[-0.2, 0.1, 0, 0.035, 0.035], [-0.33, 0.07, -0.07, 0.05, 0.05], [-0.34, 0.085, -0.23, 0.082, 0.08], [-0.2, 0.09, -0.34, 0.095, 0.09], [-0.01, 0.075, -0.36, 0.07, 0.07], [0.15, 0.05, -0.29, 0.006, 0.006]],
};
const FRONT = {
  stand: [[0.21, 0.5, 0.05, 0.075, 0.05], [0.2, 0.36, 0.062, 0.046, 0.036], [0.205, 0.2, 0.062, 0.03, 0.027], [0.2, 0.06, 0.062, 0.025, 0.025], [0.235, 0.032, 0.062, 0.03, 0.033], [0.3, 0.02, 0.062, 0.008, 0.014]],
  sit: [[0.06, 0.52, 0.05, 0.08, 0.05], [0.1, 0.36, 0.062, 0.05, 0.038], [0.12, 0.2, 0.058, 0.031, 0.028], [0.12, 0.06, 0.055, 0.026, 0.026], [0.155, 0.032, 0.055, 0.03, 0.034], [0.22, 0.02, 0.055, 0.008, 0.014]],
};
const HIND = {
  stand: [[-0.23, 0.53, 0.045, 0.1, 0.055], [-0.2, 0.39, 0.065, 0.075, 0.045], [-0.275, 0.24, 0.068, 0.034, 0.028], [-0.262, 0.07, 0.068, 0.026, 0.025], [-0.225, 0.032, 0.068, 0.03, 0.033], [-0.16, 0.02, 0.068, 0.008, 0.014]],
  sit: [[-0.17, 0.24, 0.085, 0.1, 0.055], [-0.06, 0.2, 0.105, 0.09, 0.05], [-0.1, 0.09, 0.115, 0.06, 0.042], [-0.05, 0.035, 0.115, 0.032, 0.03], [0, 0.026, 0.115, 0.025, 0.03], [0.045, 0.018, 0.115, 0.006, 0.01]],
};
const HEAD = [[-0.115, 0.005, 0, 0.01, 0.01], [-0.095, 0.008, 0, 0.062, 0.07], [-0.035, 0.012, 0, 0.098, 0.112], [0.035, 0.002, 0, 0.09, 0.108], [0.08, -0.018, 0, 0.064, 0.07], [0.126, -0.036, 0, 0.041, 0.04], [0.181, -0.047, 0, 0.026, 0.026], [0.2, -0.05, 0, 0.006, 0.006]];

/** Натягує шкуру на точки. paint(t, under) дає колір: t — уздовж, under — 1 знизу, −1 зверху. */
function skin(count, sides, rings, paint) {
  const geometry = new THREE.BufferGeometry();
  const grid = new Float32Array((rings + 1) * sides * 3);
  const colors = new Float32Array(grid.length);
  const index = [];
  for (let i = 0; i <= rings; i += 1) for (let j = 0; j < sides; j += 1) {
    const [n, k] = [i * sides + j, i * sides + (j + 1) % sides];
    paint(i / rings, -Math.sin(j / sides * Math.PI * 2)).toArray(colors, n * 3);
    if (i < rings) index.push(n, k, n + sides, k, k + sides, n + sides);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(grid, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false; // форма щокадру нова

  const line = Array.from({ length: rings + 1 }, () => new Float32Array(5));
  const [tangent, side, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  return { mesh, shape(points) {
    line.forEach((out, i) => { // плавна крива через точки (Кетмулл — Ром)
      const f = i / rings * (count - 1);
      const n = Math.min(count - 2, Math.floor(f));
      const t = f - n;
      const [a, b, c, d] = [points[Math.max(0, n - 1)], points[n], points[n + 1], points[Math.min(count - 1, n + 2)]];
      for (let k = 0; k < 5; k += 1) out[k] = 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
    });
    side.set(0, 0, 1);
    line.forEach((p, i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(rings, i + 1)]];
      tangent.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      side.addScaledVector(tangent, -side.dot(tangent)).normalize();
      up.crossVectors(side, tangent);
      for (let j = 0; j < sides; j += 1) {
        const angle = j / sides * Math.PI * 2;
        const [w, h] = [Math.cos(angle) * Math.max(0.004, p[4]), Math.sin(angle) * Math.max(0.004, p[3])];
        const n = (i * sides + j) * 3;
        grid[n] = p[0] + side.x * w + up.x * h;
        grid[n + 1] = p[1] + side.y * w + up.y * h;
        grid[n + 2] = p[2] + side.z * w + up.z * h;
      }
    });
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  } };
}

export function makeFox() {
  const fox = new THREE.Group();
  const [fur, shade, cream, sock] = ['#e88240', '#dc7232', '#fff3e2', '#5a4036'].map((color) => new THREE.Color(color));
  const mixed = new THREE.Color();
  const blend = (a, b, amount) => mixed.lerpColors(a, b, smoothstep(amount, 0, 1));

  const body = skin(9, 22, 30, (t, under) => (under > 0 && t > 0.34 ? blend(fur, cream, (under - 0.45) * 3.2 * Math.min(1, (t - 0.3) * 6)) : blend(fur, shade, (-under - 0.45) * 1.6)));
  const tail = skin(6, 22, 30, (t, under) => (t > 0.55 ? blend(fur, cream, (t - 0.66) * 9 + 0.2) : blend(fur, shade, (-under - 0.4) * 1.4)));
  const legs = [[FRONT, 1, 0], [FRONT, -1, Math.PI], [HIND, 1, Math.PI], [HIND, -1, 0]].map(([keys, side, phase]) => ({ keys, side, phase, ...skin(6, 15, 22, (t) => blend(fur, sock, (t - 0.36) * 7)) }));
  const face = skin(8, 22, 30, (t, under) => (t > 0.24 ? blend(fur, cream, (under - 0.12 - Math.max(0, 0.42 - t)) * 4.5) : mixed.copy(fur)));
  face.shape(HEAD);

  const head = new THREE.Group();
  head.scale.setScalar(1.36);
  head.add(face.mesh);
  const [furry, creamy, darkish] = [fur, cream, sock].map((color) => new THREE.MeshLambertMaterial({ color }));
  const black = new THREE.MeshBasicMaterial({ color: '#1b1310' });
  const part = (parent, geometry, material, [x, y, z], scale = [1, 1, 1]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(...scale);
    parent.add(mesh);
    return mesh;
  };
  const eyes = [-1, 1].map((side) => {
    const ear = new THREE.Group();
    ear.position.set(-0.045, 0.075, side * 0.066);
    ear.rotation.set(side * 0.24, side * -0.35, 0.12);
    part(ear, new THREE.ConeGeometry(0.058, 0.17, 18), furry, [0, 0.07, 0], [0.55, 1, 1]);
    part(ear, new THREE.ConeGeometry(0.036, 0.115, 18), creamy, [0.018, 0.055, 0], [0.5, 1, 1]);
    part(ear, new THREE.ConeGeometry(0.0215, 0.06, 18), darkish, [0, 0.128, 0], [0.62, 1, 1]);
    head.add(ear);
    part(head, new THREE.ConeGeometry(0.04, 0.115, 19), creamy, [-0.012, -0.046, side * 0.083], [1, 1, 0.5]).rotation.set(side * 0.35, 0, 2.05); // щока
    return part(head, new THREE.SphereGeometry(0.019, 14, 10), black, [0.073, 0.028, side * 0.069]);
  });
  part(head, new THREE.SphereGeometry(0.017, 14, 10), black, [0.199, -0.042, 0]);
  fox.add(body.mesh, tail.mesh, head, ...legs.map(({ mesh }) => mesh));
  fox.scale.setScalar(1.62);
  fox.visible = false;

  /** way — від лісу (0) до ватри (1); rest — наскільки вже сіло; leaving — розворот до лісу (0–1). */
  function pose(time, way, rest, leaving) {
    fox.visible = way > 0;
    if (!fox.visible) return;
    const sit = smoothstep(rest, 0, 1);
    const walk = smoothstep(Math.min(way, 1 - way), 0, 0.09); // кроки меншають, а не обриваються
    const stride = time * 6.5;
    const bob = walk * Math.abs(Math.sin(stride)) * 0.014;
    fox.position.lerpVectors(FROM, TO, way);
    fox.rotation.y = lerp(HEADING + Math.PI * leaving, FACING, sit);

    const between = (keys, change) => keys.stand.map((from, i) => {
      const p = from.map((value, k) => lerp(value, keys.sit[i][k], sit));
      p[1] *= lerp(TALL, (1 + TALL) / 2, sit);
      p[3] *= THICK;
      p[4] *= THICK;
      change(p, i);
      return p;
    });
    const spine = between(BODY, (p, i) => {
      p[1] += bob;
      if (i > 1 && i < 6) p[3] += Math.sin(time * 1.8) * 0.004 * sit; // дихає
    });
    body.shape(spine);
    tail.shape(between(TAIL, (p, i) => {
      p[1] += bob + walk * Math.sin(stride - i * 0.7) * 0.008 * i + sit * Math.max(0, Math.sin(time * 1.3)) * 0.05 * Math.max(0, i - 3);
      p[2] += walk * Math.sin(stride * 0.5 - i * 0.6) * 0.016 * i;
    }));
    legs.forEach(({ keys, side, phase, shape }) => shape(between(keys, (p, i) => {
      const down = Math.min(1, i / 3);
      p[0] += walk * Math.sin(stride + phase) * 0.12 * down;
      p[1] += walk * Math.max(0, Math.cos(stride + phase)) * 0.055 * down;
      p[2] *= side;
    })));
    head.position.set(spine[7][0] + 0.045, spine[7][1] + 0.05, 0);
    head.rotation.set(sit * Math.sin(time * 0.37) ** 7 * 0.25, sit * Math.sin(time * 0.5) * 0.32, Math.sin(stride * 2) * 0.02 * walk - 0.1);
    eyes.forEach((eye) => { eye.scale.y = Math.sin(time * 0.9) > 0.985 ? 0.12 : 1; }); // кліпає
  }
  return { fox, pose };
}
