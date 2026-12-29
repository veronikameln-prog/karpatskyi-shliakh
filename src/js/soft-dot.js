import * as THREE from 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.module.min.js';

const SIZE = 128;

/** М'яка кругла біла пляма: stops — [відстань від центра 0…1, непрозорість].
    Рахуємо пікселі самі: Safari на Mac домішує шум у напівпрозоре 2D-полотно, і сяйво вкривалося цятками. */
export function softDot(stops) {
  const data = new Uint8Array(SIZE * SIZE * 4).fill(255);
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const far = Math.min(1, Math.hypot((i % SIZE) + 0.5 - SIZE / 2, Math.floor(i / SIZE) + 0.5 - SIZE / 2) / (SIZE / 2));
    const next = Math.max(1, stops.findIndex(([at]) => at >= far));
    const [[from, a], [to, b]] = [stops[next - 1], stops[next]];
    data[i * 4 + 3] = Math.round(255 * (a + (b - a) * Math.max(0, (far - from) / (to - from))));
  }
  const map = new THREE.DataTexture(data, SIZE, SIZE);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
