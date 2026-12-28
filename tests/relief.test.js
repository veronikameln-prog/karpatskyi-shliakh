import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location ??= new URL('http://localhost/');
globalThis.window ??= globalThis;
const { heightOnModel, markTotals, placeOnModel } = await import('../src/js/relief.js');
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

test('стежка починається біля старту, проходить через вершину, не рветься й не виходить за модель', () => {
  for (const route of routes) {
    const { km, parts } = JSON.parse(read(`relief/${route.id}.json`));
    const model = index[route.id];
    const line = parts.flatMap((part) => part.line);
    const away = (a, b) => Math.hypot((a[0] - b[0]) * 111.32, (a[1] - b[1]) * 74);
    const closest = (point) => Math.min(...line.map((p) => away(p, point)));
    assert.ok(away(line[0], route.coords.start) < 0.35, `${route.id}: початок`);
    assert.ok(closest(route.coords.peak) < 0.15, `${route.id}: вершина`);
    if (route.coords.end) assert.ok(away(line.at(-1), route.coords.end) < 0.35, `${route.id}: кінець`);
    parts.slice(1).forEach((part, i) => assert.deepEqual(part.line[0], parts[i].line.at(-1), `${route.id}: розрив`));
    line.forEach((p) => placeOnModel(model, p).forEach((share) => assert.ok(share > 0 && share < 1, `${route.id}: за межами моделі`)));
    assert.ok(Math.abs(parts.reduce((sum, part) => sum + part.km, 0) - km) < 0.15, `${route.id}: довжина`);
  }
});

test('легенда складає однакові маркування й не показує клаптиків', () => {
  assert.deepEqual(markTotals([{ mark: 'red', km: 1 }, { mark: null, km: 0.05 }, { mark: 'red', km: 2 }]), [['red', 3]]);
});

test('у каталозі повна відстань (туди й назад або весь траверс), а на день — не більш ніж 8 годин ходи', () => {
  for (const route of routes) {
    const { km, oneWay } = JSON.parse(read(`relief/${route.id}.json`));
    assert.ok(route.distanceKm >= km * (oneWay ? 1.55 : 0.98), `${route.id}: ${route.distanceKm} км, а лінія ${km}`);
    const hours = route.distanceKm / 4 + route.gainM / 400; // 4 км/год і 400 м підйому за годину
    assert.ok(hours / route.days <= 8, `${route.id}: ${hours.toFixed(1)} год на ${route.days} дн.`);
  }
});

test('набір висоти в каталозі відповідає профілю стежки', () => {
  // Коливання до 20 м — похибка даних висот, а не підйом
  const climb = (heights) => {
    let up = 0;
    let low = heights[0];
    for (const h of heights) {
      if (h < low) low = h;
      else if (h - low >= 20) [up, low] = [up + h - low, h];
    }
    return up;
  };
  for (const route of routes.filter(({ id }) => id !== 'gereshaska')) { // звідти назад — коротшою дорогою повз Близницю
    const { profile, oneWay } = JSON.parse(read(`relief/climb-${route.id}.json`));
    const gain = climb(oneWay ? [...profile, ...[...profile].reverse()] : profile);
    assert.ok(Math.abs(route.gainM - gain) <= 50, `${route.id}: ${route.gainM} м, а за профілем ${gain}`);
  }
});
