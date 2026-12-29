// Лис із футера: виходить з лісу, підходить до ватри й сідає грітися. Сцена — footer-camp.js.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const FROM = new THREE.Vector3(8.8, 0, -2.6);
const TO = new THREE.Vector3(2.75, 0, -0.25);
const LEG = 0.48;
const { lerp } = THREE.MathUtils;
const soft = (color) => new THREE.MeshLambertMaterial({ color });

/** Гладка фігура обертання навколо осі y за кількома точками [радіус, висота]. */
export function turned(points, segments = 20, steps = 16) {
  const curve = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.LatheGeometry(curve.getPoints(steps).map((p) => p.setX(Math.max(0, p.x))), segments);
}

/** Лис дивиться вздовж +x. Початок тулуба — у крижах, тож лис сідає простим поворотом тулуба. */
export function makeFox() {
  const fox = new THREE.Group();
  const fur = soft('#dd6f2e');
  const cream = soft('#fbeedd');
  const sock = soft('#46302a');
  const black = new THREE.MeshBasicMaterial({ color: '#1d1512' });
  const shine = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const ball = new THREE.SphereGeometry(1, 24, 18);
  const part = (parent, geometry, material, position, scale = 1, [rx, ry, rz] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.rotation.set(rx, ry, rz);
    if (Array.isArray(scale)) mesh.scale.set(...scale);
    else mesh.scale.setScalar(scale);
    parent.add(mesh);
    return mesh;
  };

  // Тулуб: вузькі криза, підтягнутий живіт, глибокі груди; з боків сплюснутий
  const body = new THREE.Group();
  part(body, turned([[0, -0.17], [0.09, -0.13], [0.135, -0.01], [0.115, 0.2], [0.112, 0.33], [0.15, 0.52], [0.13, 0.65], [0.06, 0.75], [0, 0.78]]), fur, [0, 0, 0], [1.08, 1, 0.8], [0, 0, -Math.PI / 2]);
  part(body, turned([[0, -0.3], [0.05, -0.2], [0.1, -0.04], [0.1, 0.1], [0.05, 0.2], [0, 0.23]]), cream, [0.52, -0.066, 0], [1, 1, 0.85], [0, 0, -Math.PI / 2 + 0.1]); // манишка

  const neck = new THREE.Group();
  neck.position.set(0.62, 0.05, 0);
  part(neck, turned([[0.13, -0.08], [0.125, 0.02], [0.095, 0.16], [0.085, 0.28]]), fur, [0, 0, 0], [1, 1, 0.85], [0, 0, -0.32]);
  const head = new THREE.Group();
  head.position.set(0.12, 0.3, 0);
  part(head, ball, fur, [0, 0, 0], [0.165, 0.13, 0.155]);
  part(head, ball, fur, [0.07, 0.035, 0], [0.12, 0.085, 0.1]); // лоб
  [-1, 1].forEach((side) => {
    part(head, turned([[0, -0.07], [0.055, -0.03], [0.06, 0.03], [0.03, 0.1], [0, 0.15]], 16), cream, [0.045, -0.045, side * 0.095], [1.25, 1.3, 0.85], [side * 0.5, 0, 1.75]); // щока гострим кінцем назад
    const ear = part(head, turned([[0.08, 0], [0.072, 0.09], [0.03, 0.23], [0, 0.29]], 16), fur, [-0.035, 0.08, side * 0.095], [0.5, 1, 0.95], [side * 0.26, side * 0.25, 0.1]);
    part(ear, turned([[0.052, 0], [0.043, 0.08], [0, 0.2]], 12), cream, [0.05, 0.02, 0], [0.5, 1, 1]);
    part(ear, turned([[0.036, 0], [0.022, 0.06], [0, 0.1]], 12), sock, [0, 0.2, 0], [1.05, 1, 1]);
    part(head, ball, black, [0.142, 0.03, side * 0.075], [0.02, 0.026, 0.024], [0, 0, 0.3]);
    part(head, ball, shine, [0.16, 0.041, side * 0.075], 0.007);
  });
  part(head, turned([[0.095, 0], [0.066, 0.1], [0.034, 0.2], [0.022, 0.26], [0, 0.275]]), fur, [0.09, -0.02, 0], [0.8, 1, 0.9], [0, 0, -Math.PI / 2 - 0.16]);
  part(head, ball, cream, [0.2, -0.066, 0], [0.12, 0.026, 0.042], [0, 0, -0.16]);
  part(head, ball, black, [0.362, -0.062, 0], [0.024, 0.022, 0.026]);
  neck.add(head);

  // Хвіст із трьох ланок: гнеться м'яко, а не махає, як палиця
  const tail = new THREE.Group();
  tail.position.set(-0.14, 0.04, 0);
  const middle = new THREE.Group();
  middle.position.x = -0.26;
  const tip = new THREE.Group();
  tip.position.x = -0.24;
  const brush = (parent, points, material, x) => part(parent, turned(points), material, [x, 0, 0], 1, [0, 0, Math.PI / 2]);
  brush(tail, [[0.035, -0.06], [0.05, 0.08], [0.085, 0.24], [0.06, 0.34], [0, 0.37]], fur, 0);
  brush(middle, [[0, -0.1], [0.08, -0.03], [0.115, 0.12], [0.1, 0.26], [0, 0.36]], fur, 0);
  brush(tip, [[0, -0.12], [0.1, -0.03], [0.112, 0.06], [0.085, 0.16], [0, 0.22]], fur, 0);
  brush(tip, [[0, 0.02], [0.095, 0.08], [0.075, 0.2], [0.03, 0.34], [0, 0.42]], cream, 0);
  middle.add(tip);
  tail.add(middle);
  body.add(neck, tail);

  const limb = turned([[0.055, 0], [0.042, -0.2], [0.027, -0.4], [0.026, -LEG]].reverse(), 14);
  const paw = turned([[0.026, 0.2], [0.032, 0.17], [0.031, 0.06], [0.03, 0], [0, 0]].reverse(), 14);
  const leg = (x, z) => {
    const joint = new THREE.Group();
    joint.position.set(x, LEG, z);
    const shin = part(joint, limb, fur, [0, 0, 0]);
    const foot = part(joint, paw, sock, [0, -LEG, 0]);
    part(foot, ball, sock, [0.025, 0.022, 0], [0.055, 0.026, 0.036]);
    fox.add(joint);
    return { joint, shin, foot };
  };
  const front = [leg(0.28, 0.07), leg(0.28, -0.07)];
  const hind = [leg(-0.28, 0.075), leg(-0.28, -0.075)];
  const thighs = [1, -1].map((side) => part(fox, ball, fur, [-0.26, 0.3, side * 0.075], [0.12, 0.16, 0.06]));
  fox.add(body);
  fox.scale.setScalar(1.5);
  fox.visible = false;
  const heading = Math.atan2(FROM.z - TO.z, TO.x - FROM.x) - Math.PI * 2; // від лісу до ватри

  /** way — від лісу (0) до ватри (1); rest — наскільки лис уже сів. */
  function pose(time, way, rest, leaving) {
    fox.visible = way > 0;
    if (!fox.visible) return;
    const walk = way < 1 ? 1 : 0;
    const stride = time * 8.5;
    fox.position.lerpVectors(FROM, TO, way);
    fox.rotation.y = lerp(heading + (leaving ? Math.PI : 0), -2.0, rest); // сидячи обертається мордою до глядача

    const pitch = lerp(0, 0.98, rest);
    body.rotation.z = pitch + Math.sin(time * 1.9) * 0.012 * rest;
    body.position.set(-0.3, lerp(0.55 + walk * Math.abs(Math.sin(stride)) * 0.02, 0.2, rest), 0);
    neck.rotation.z = -pitch * 0.92 + walk * Math.sin(stride * 2) * 0.03;
    head.rotation.set(Math.sin(time * 0.37) ** 9 * 0.35 * rest, Math.sin(time * 0.55) * 0.3 * rest, 0);

    [...front, ...hind].forEach(({ joint, shin, foot }, i) => {
      const isFront = i < 2;
      const phase = i === 0 || i === 3 ? 0 : Math.PI;
      joint.rotation.z = walk * Math.sin(stride + phase) * 0.5;
      // Сидячи передні лапи витягуються від грудей до землі, а задні ховаються під стегнами
      const height = isFront ? lerp(LEG, 0.56, rest) : lerp(LEG, 0.1, rest);
      joint.position.x = isFront ? lerp(0.24, 0.1, rest) : lerp(-0.3, -0.12, rest);
      joint.position.y = height;
      shin.scale.y = height / LEG;
      foot.position.y = -height;
    });
    thighs.forEach((thigh) => {
      thigh.position.set(lerp(-0.28, -0.2, rest), lerp(0.47, 0.17, rest), thigh.position.z);
      thigh.scale.set(lerp(0.095, 0.19, rest), lerp(0.17, 0.16, rest), lerp(0.05, 0.075, rest));
    });
    tail.rotation.set(0, lerp(Math.sin(stride) * 0.12 * walk, 0.75, rest), lerp(0.35, -pitch - 0.08, rest));
    middle.rotation.set(0, lerp(Math.sin(stride - 0.8) * 0.18, 0.6 + Math.sin(time * 1.2) * 0.12, rest), lerp(-0.2, 0, rest));
    tip.rotation.y = lerp(Math.sin(stride - 1.6) * 0.2, 0.55 + Math.sin(time * 1.2 - 0.7) * 0.2, rest);
  }

  return { fox, pose };
}
