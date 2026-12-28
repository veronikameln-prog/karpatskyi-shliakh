// Орієнтири 3D-сцени (ascent-scene.js): вказівники, джерела, укриття, намети, вівці й підписи. Розміри умовні, місця — справжні.
import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const paint = (color, flatShading = false) => new THREE.MeshLambertMaterial({ color, flatShading });
const WOOD = paint('#7a5637');
const DARK_WOOD = paint('#4f3826');
const STONE = paint('#8b8c85', true);
const ROOF = paint('#6b4636', true);

function build(...parts) {
  const group = new THREE.Group();
  parts.forEach(([geometry, material, [x, y, z], [rx, ry, rz] = [0, 0, 0]]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    group.add(mesh);
  });
  return group;
}
const box = (...size) => new THREE.BoxGeometry(...size);
const post = (height, radius = 0.07) => new THREE.CylinderGeometry(radius, radius, height, 6);

/** Дощечка-стрілка туристичного знака: біла з кольоровою смугою. */
function arrow() {
  const shape = new THREE.Shape([[-0.75, -0.17], [0.6, -0.17], [0.85, 0], [0.6, 0.17], [-0.75, 0.17]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false });
}

const MODELS = {
  guidepost: () => build(
    [post(3), WOOD, [0, 1.4, 0]],
    ...[['#f4f1e4', 2.65, 0.25, 0], ['#ffd21f', 2.2, -0.35, Math.PI], ['#f4f1e4', 1.75, 0.1, 0]].map(([color, y, turn, flip]) => [arrow(), paint(color), [0, y, 0.05], [0, turn + flip, 0]]),
  ),
  board: () => build(
    [post(2.2), WOOD, [-0.8, 1, 0]], [post(2.2), WOOD, [0.8, 1, 0]],
    [box(1.8, 1.1, 0.08), paint('#e9e2c8'), [0, 1.5, 0]], [box(1.1, 0.65, 0.1), paint('#7fae78'), [-0.15, 1.5, 0.01]],
    [box(2.1, 0.1, 0.6), ROOF, [0, 2.2, 0], [0.25, 0, 0]],
  ),
  spring: () => build(
    ...Array.from({ length: 7 }, (_, i) => [new THREE.DodecahedronGeometry(0.3 + (i % 3) * 0.08), STONE, [Math.cos(i * 0.75 + 2.6) * 0.8, 0.12, Math.sin(i * 0.75 + 2.6) * 0.8]]),
    [new THREE.CircleGeometry(0.75, 16).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#4d9dbd', specular: '#c8b48e' }), [0, 0.16, 0]],
    [box(0.14, 0.1, 0.9), WOOD, [0, 0.6, -0.45], [0.2, 0, 0]],
  ),
  shelter: () => build(
    ...[[-0.9, -0.7], [0.9, -0.7], [-0.9, 0.7], [0.9, 0.7]].map(([x, z]) => [post(1.7), WOOD, [x, 0.8, z]]),
    [new THREE.ConeGeometry(1.9, 1.1, 4).rotateY(Math.PI / 4), ROOF, [0, 2.1, 0]],
    [box(1.5, 0.1, 0.5), DARK_WOOD, [0, 0.7, 0]], [box(1.5, 0.08, 0.3), WOOD, [0, 0.4, 0.6]],
  ),
  hut: () => build(
    [box(2.6, 1.5, 2), WOOD, [0, 0.7, 0]], [box(0.5, 0.95, 0.06), DARK_WOOD, [0.5, 0.5, 1.01]],
    [box(0.5, 0.45, 0.06), new THREE.MeshBasicMaterial({ color: '#ffcf7a' }), [-0.5, 0.8, 1.01]],
    [box(3.1, 0.12, 1.65), ROOF, [0, 1.85, 0.62], [0.72, 0, 0]], [box(3.1, 0.12, 1.65), ROOF, [0, 1.85, -0.62], [-0.72, 0, 0]],
    [box(0.35, 0.9, 0.35), STONE, [-0.8, 2.3, -0.4]],
  ),
  camp: () => build(
    ...[['#e8743b', -0.9, 0.3], ['#3f8fc4', 1, -0.5]].map(([color, x, turn]) => [new THREE.CylinderGeometry(0.75, 0.75, 1.7, 3).rotateX(Math.PI / 2).rotateZ(Math.PI), paint(color, true), [x, 0.35, 0], [0, turn, 0]]),
    ...Array.from({ length: 6 }, (_, i) => [new THREE.DodecahedronGeometry(0.14), STONE, [Math.cos(i) * 0.4, 0.05, 1.7 + Math.sin(i) * 0.4]]),
    [new THREE.ConeGeometry(0.2, 0.5, 6), new THREE.MeshBasicMaterial({ color: '#ffb347' }), [0, 0.3, 1.7]],
  ),
  viewpoint: () => build(
    [box(1.7, 0.1, 0.45), WOOD, [0, 0.55, 0]], [box(1.7, 0.4, 0.08), WOOD, [0, 0.95, -0.22], [-0.15, 0, 0]],
    [box(0.12, 0.55, 0.4), DARK_WOOD, [-0.65, 0.25, 0]], [box(0.12, 0.55, 0.4), DARK_WOOD, [0.65, 0.25, 0]],
  ),
  memorial: () => build([box(1.5, 0.3, 1), STONE, [0, 0.12, 0]], [box(0.9, 1.7, 0.3), paint('#77787a'), [0, 1.05, 0]], [box(0.6, 0.7, 0.04), paint('#b9b4a4'), [0, 1.25, 0.16]]),
  cross: () => build([box(0.2, 2.8, 0.2), DARK_WOOD, [0, 1.3, 0]], [box(1.3, 0.2, 0.2), DARK_WOOD, [0, 2, 0]], [new THREE.DodecahedronGeometry(0.55), STONE, [0, 0.05, 0]]),
};
export const landmark = (kind) => MODELS[kind]();

/** Підпис сталого розміру на екрані, завжди обличчям до камери. */
export function label(text) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const font = '600 30px Inter, "Segoe UI", sans-serif';
  const line = text.length > 34 ? `${text.slice(0, 33)}…` : text;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(line).width) + 36;
  canvas.height = 52;
  context.font = font; // зміна розміру скидає налаштування
  context.fillStyle = 'rgba(8, 24, 20, 0.72)';
  context.beginPath();
  context.roundRect(0, 0, canvas.width, 52, 26);
  context.fill();
  context.fillStyle = '#fff';
  context.textBaseline = 'middle';
  context.fillText(line, 18, 27);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false }));
  sprite.scale.set((canvas.width / 52) * 0.03, 0.03, 1);
  sprite.renderOrder = 2;
  return sprite;
}

/** Вівці: тулуб і голова — два виклики на всю отару. */
export function sheep(spots) {
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  [[new THREE.IcosahedronGeometry(0.34, 1).scale(1.35, 0.95, 0.9).translate(0, 0.42, 0), '#f1ece0'], [new THREE.IcosahedronGeometry(0.15, 1).translate(0.52, 0.55, 0), '#3a332d']].forEach(([geometry, color]) => {
    const mesh = new THREE.InstancedMesh(geometry, paint(color), spots.length);
    spots.forEach(({ x, y, z, turn }, i) => mesh.setMatrixAt(i, matrix.makeRotationY(turn).setPosition(x, y, z)));
    group.add(mesh);
  });
  return group;
}
