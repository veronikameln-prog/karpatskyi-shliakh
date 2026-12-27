import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= new URL('http://localhost/');
globalThis.window ??= globalThis;
const { heightOnModel, placeOnModel } = await import('../src/js/relief.js');
const read = (path) => readFileSync(new URL(`../data/${path}`, import.meta.url));
const index = JSON.parse(read('relief/index.json'));
const { routes } = JSON.parse(read('data.json'));

test('рельєф є для кожного маршруту, і точки в ньому ті самі, що в каталозі', () => {
  for (const route of routes) assert.deepEqual(index[route.id]?.coords, route.coords, `${route.id}: запусти node scripts/make-relief.mjs`);
});

test('позначка найвищої точки стоїть на своїй висоті, а не десь на схилі', () => {
  for (const route of routes) {
    const model = index[route.id];
    const file = read(`relief/${route.id}.bin`);
    const heights = new Int16Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
    assert.equal(heights.length, model.size ** 2);
    const height = heightOnModel(heights, model.size, placeOnModel(model, route.coords.peak));
    // Що більша ділянка, то рідша сітка й сильніше згладжено гостру вершину
    const spacing = (model.half * 2000) / (model.size - 1);
    assert.ok(Math.abs(height - route.peakM) <= 60 + spacing * 0.15, `${route.id}: ${Math.round(height)} м замість ${route.peakM}`);
  }
});
