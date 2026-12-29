import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { climbs } from '../scripts/climb-list.mjs';
import { climbPanels } from '../scripts/climb-panels.mjs';
import { altitudeAt, climbAt, panelAt, progressForPanel } from '../src/js/ascent-path.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url)));
const dictionaries = ['en', 'pl'].map((lang) => read(`i18n/${lang}.json`));

test('3D-підйом є для кожного маршруту й місця, а зупинки стоять на своїй висоті', () => {
  for (const route of climbs) {
    const climb = read(`relief/climb-${route.id}.json`);
    assert.ok(existsSync(new URL(`../data/relief/climb-${route.id}.bin`, import.meta.url)), route.id);
    assert.equal(climb.base, climb.profile[0]);
    assert.equal(climb.trail.length, climb.profile.length);
    const goal = climb.stops.find((stop) => stop.goal);
    if (route.peakM) assert.equal(goal.altitude, route.peakM, `${route.id}: висота мети`);
    for (const { name, kind, at, altitude } of climb.stops) {
      if (kind === 'peak') assert.ok(Math.abs(altitudeAt(at, climb.profile) - altitude) <= 15, `${route.id}: ${name}`);
    }
    // Рівні відрізки без розривів
    const steps = climb.trail.slice(1).map((p, i) => Math.hypot(p[0] - climb.trail[i][0], p[1] - climb.trail[i][1]));
    assert.ok(Math.max(...steps) < (climb.lengthKm / 319) * 1.2, `${route.id}: розрив стежки`);
  }
});

test('панелі йдуть по порядку, кнопки шкали ведуть до своїх, тексти перекладено', () => {
  for (const route of climbs) {
    const panels = [{ from: -1 }, ...climbPanels(route, read(`relief/climb-${route.id}.json`))];
    panels.slice(1).forEach((panel, i) => assert.ok(panel.from - panels[i].from >= 0.04, `${route.id}: «${panel.title}» заблизько`));
    panels.forEach((panel, i) => {
      const climb = climbAt(progressForPanel(i, panels));
      assert.equal(panelAt(climb, panels), i, `${route.id}: «${panel.title}»`);
      assert.ok(climb <= (panel.to ?? 2), `${route.id}: «${panel.title}» сховано там, куди веде кнопка`);
    });
    for (const { title, text } of panels.slice(1)) {
      for (const dict of dictionaries) for (const line of [title, text]) assert.ok(dict[line.replace(/\d+/g, '{0}')] ?? dict[line], `немає перекладу «${line}»`);
    }
  }
});

test('береги озер замкнені й не перетинають самі себе (інакше у воді діри)', () => {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (const route of climbs) {
    for (const { shore } of read(`relief/climb-${route.id}.json`).water) {
      const edges = shore.map((p, i) => [p, shore[(i + 1) % shore.length]]).filter(([a, b]) => a.join() !== b.join());
      edges.forEach(([a, b], i) => edges.slice(i + 2).forEach(([c, d]) => {
        assert.ok(side(a, b, c) * side(a, b, d) >= 0 || side(c, d, a) * side(c, d, b) >= 0, `${route.id}: берег перетинає себе`);
      }));
    }
  }
});

test('місцевість: покрив цілий, орієнтири стоять біля стежки, перші кадри знято', () => {
  for (const name of ['home', ...climbs.map((route) => route.id)]) {
    const land = read(`relief/land-${name}.json`);
    const { trail } = read(`relief/${name === 'home' ? 'home' : `climb-${name}`}.json`);
    assert.match(land.cover, new RegExp(`^[0-4]{${land.cells ** 2}}$`), name);
    assert.ok(Math.max(...trail.flat().map(Math.abs)) < land.half, `${name}: стежка виходить за карту покриву`);
    for (const { kind, at } of land.things) {
      assert.match(kind, /^(guidepost|board|hut|shelter|camp|viewpoint|spring|waterfall|cross|memorial)$/);
      assert.ok(Math.min(...trail.map(([x, y]) => Math.hypot(x - at[0], y - at[1]))) <= 0.5, `${name}: ${kind} далеко від стежки`);
    }
    for (const kind of ['wide-day', 'wide-night', 'tall-day', 'tall-night']) assert.ok(existsSync(new URL(`../assets/img/posters/${name}-${kind}.webp`, import.meta.url)), `${name}: node scripts/make-posters.mjs`);
  }
});
