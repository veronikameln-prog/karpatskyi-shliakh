import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayPlan, walkHours } from '../scripts/day-plan.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const { routes } = read('data/data.json');
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

test('час ходьби: рівна дорога — 4 км/год і перепочинки, підйом її сповільнює', () => {
  assert.ok(Math.abs(walkHours([500, 500, 500], 8).at(-1) - 2.3) < 0.01);
  assert.ok(walkHours([500, 1100], 8).at(-1) > walkHours([500, 500], 8).at(-1));
});

test('кожен маршрут: день починається о 08:00, час іде вперед, до темряви всі на місці', () => {
  for (const route of routes) {
    const plan = dayPlan(route, read(`data/relief/climb-${route.id}.json`));
    assert.equal(plan.length, route.days, route.id);
    assert.equal(plan[0][0].time, '08:00', route.id);
    plan.forEach((items) => {
      assert.ok(items.length, route.id);
      items.forEach(({ time }, i) => {
        if (i) assert.ok(minutes(time) >= minutes(items[i - 1].time), `${route.id}: ${time}`);
        assert.ok(minutes(time) <= 19 * 60, `${route.id}: ${time} – задовгий день`);
      });
    });
  }
});
