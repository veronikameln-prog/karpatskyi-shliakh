// 3D-карта регіонів: стиснуті висоти розпаковуються у справжні, а кожне фото має автора на сторінці «Про нас».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));

test('висоти: Чорногора розпаковується, а найвища точка — Говерла', async () => {
  const scope = { Response, DecompressionStream, Int16Array, Float32Array };
  runInNewContext(`${read('src/js/regions-map-worker.js')};this.unpack = unpack`, scope);
  const heights = await scope.unpack(new Response(read('assets/regions-map/map-chornohora.bin')), 512);
  assert.equal(heights.length, 512 * 512);
  const top = heights.reduce((a, b) => Math.max(a, b));
  assert.ok(top > 1950 && top <= 2070, `найвища точка ${top} м`);
});

test('місця на карті: сторінка, фото й автор є для кожного', () => {
  const about = read('src/pages/about.html').toString();
  const credits = JSON.parse(read('assets/regions-map/peak-photos.json'));
  const places = JSON.parse(read('data/places.json'));
  assert.equal(places.length, Object.keys(credits).length);
  for (const { id, route } of places) {
    assert.ok(existsSync(new URL(`../${route ? `route-${route}` : `place-${id}`}.html`, import.meta.url)), `${id}: немає сторінки`);
    assert.ok(existsSync(new URL(`../assets/regions-map/peak-${id}.webp`, import.meta.url)), id);
    const author = credits[id].author.replace(' at Ukrainian Wikipedia', '').replace('Wikimapia user Vital38 – ', '');
    assert.ok(about.includes(author), `${id}: ${author}`);
  }
});
