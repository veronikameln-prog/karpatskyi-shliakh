// Інтеграційні тести REST API: справжній createApp() з MemoryStore і керованим годинником.
// Запит іде тим самим шляхом, що й на Netlify: Request → роутер → сервіс → сховище → Response.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../server/app.js';
import { MemoryStore } from '../server/lib/store.js';
import { newId } from '../server/lib/security.js';

const data = JSON.parse(readFileSync(new URL('../data/data.json', import.meta.url), 'utf8'));
const TOKEN = 'test-admin-token-0123456789';
const silent = { info() {}, warn() {}, error() {} };

let app;
let store;
let now;

function setup(env = {}) {
  store = new MemoryStore();
  now = Date.parse('2026-07-01T10:00:00Z');
  app = createApp({ store, data, env: { ADMIN_TOKEN: TOKEN, ...env }, clock: () => now, logger: silent, storage: 'memory' });
}

async function call(method, path, { body, headers = {}, ip = '203.0.113.7', raw } = {}) {
  const init = { method, headers: { ...headers } };
  if (raw !== undefined) init.body = raw;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['content-type'] ??= 'application/json';
  }
  const response = await app(new Request(`https://example.test/api${path}`, init), { ip });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}
const asAdmin = { authorization: `Bearer ${TOKEN}` };

const contact = {
  name: "Мар'яна",
  email: 'Maryana@Example.com',
  phone: '+380 67 123 45 67',
  message: 'Хочемо вдвох піти на Говерлу в липні. Що порадите?',
  consent: true,
};
const review = { name: 'Тарас', rating: 4, text: 'Гарний маршрут, але на вершині дуже вітряно — беріть вітрівку.' };
const trip = { region: 'chornohora', days: 3, people: 2, difficulty: 'medium', stay: 'hut', extras: ['transfer'] };

beforeEach(() => setup());

describe('службове', () => {
  test('health', async () => {
    const res = await call('GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.storage, 'memory');
    assert.match(res.headers.get('x-request-id'), /^[0-9A-Za-z]{16}$/);
  });

  test('невідомий шлях — 404, чужий метод — 405 з Allow', async () => {
    assert.equal((await call('GET', '/nope')).status, 404);
    const res = await call('DELETE', '/routes');
    assert.equal(res.status, 405);
    assert.equal(res.body.error.code, 'method_not_allowed');
    assert.match(res.headers.get('allow'), /GET/);
  });

  test('HEAD повертає заголовки без тіла', async () => {
    const res = await call('HEAD', '/routes');
    assert.equal(res.status, 200);
    assert.equal(res.body, null);
  });

  test('непередбачена помилка → 500 без деталей назовні', async () => {
    const broken = new MemoryStore();
    broken.list = async () => { throw new Error('disk on fire'); };
    app = createApp({ store: broken, data, clock: () => now, logger: silent });
    const res = await call('GET', '/routes/hoverla/reviews');
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'internal');
    assert.doesNotMatch(JSON.stringify(res.body), /disk on fire/);
  });

  test('CORS лише для дозволених origin', async () => {
    setup({ ALLOWED_ORIGINS: 'https://partner.example' });
    const ok = await call('GET', '/regions', { headers: { origin: 'https://partner.example' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://partner.example');
    const other = await call('GET', '/regions', { headers: { origin: 'https://evil.example' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    const preflight = await call('OPTIONS', '/contact', { headers: { origin: 'https://partner.example' } });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Idempotency-Key/);
  });
});

describe('каталог', () => {
  test('регіони з кількістю маршрутів', async () => {
    const res = await call('GET', '/regions');
    assert.equal(res.body.data.length, data.regions.length);
    const total = res.body.data.reduce((s, r) => s + r.routesCount, 0);
    assert.equal(total, data.routes.length);
  });

  test('фільтри, сортування й пагінація', async () => {
    const res = await call('GET', '/routes?difficulty=easy,medium&days=1-2&sort=distance-asc&limit=3');
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length <= 3);
    for (const r of res.body.data) {
      assert.ok(['easy', 'medium'].includes(r.difficulty));
      assert.ok(r.days >= 1 && r.days <= 2);
      assert.equal(typeof r.pricePerPerson, 'number');
      assert.equal(r.description, undefined, 'у списку немає важких полів');
    }
    const distances = res.body.data.map((r) => r.distanceKm);
    assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
    assert.equal(res.body.meta.limit, 3);
    assert.equal(res.body.meta.page, 1);
  });

  test('сторінки не перетинаються й разом дають усі маршрути', async () => {
    const ids = [];
    for (let page = 1; ; page += 1) {
      const res = await call('GET', `/routes?limit=5&page=${page}`);
      ids.push(...res.body.data.map((r) => r.id));
      if (!res.body.meta.hasNext) break;
    }
    assert.equal(ids.length, data.routes.length);
    assert.equal(new Set(ids).size, ids.length);
  });

  test('пошук за текстом без урахування регістру', async () => {
    const res = await call('GET', `/routes?q=${encodeURIComponent('ГОВЕРЛ')}`);
    assert.ok(res.body.data.some((r) => r.id === 'hoverla'));
  });

  test('некоректні параметри — 422 з полями, а не порожній список', async () => {
    const res = await call('GET', '/routes?region=atlantis&sort=random&days=abc&limit=500');
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['days', 'limit', 'region', 'sort']);
  });

  test('маршрут і 404', async () => {
    const ok = await call('GET', '/routes/hoverla');
    assert.equal(ok.body.data.id, 'hoverla');
    assert.ok(ok.body.data.description);
    assert.equal((await call('GET', '/routes/nowhere')).status, 404);
    assert.equal((await call('GET', '/regions/nowhere')).status, 404);
  });

  test('ETag → 304 Not Modified', async () => {
    const first = await call('GET', '/routes/hoverla');
    const etag = first.headers.get('etag');
    assert.ok(etag);
    assert.match(first.headers.get('cache-control'), /public/);
    const second = await call('GET', '/routes/hoverla', { headers: { 'if-none-match': etag } });
    assert.equal(second.status, 304);
    assert.equal(second.body, null);
  });
});

describe('форма зв\'язку', () => {
  test('приймає коректне звернення й нормалізує дані', async () => {
    const res = await call('POST', '/contact', { body: contact });
    assert.equal(res.status, 201);
    const saved = await store.get(`messages/${res.body.data.id}`);
    assert.equal(saved.email, 'maryana@example.com');
    assert.equal(saved.phone, '+380671234567');
    assert.equal(saved.status, 'new');
    assert.ok(saved.consentAt);
    assert.doesNotMatch(JSON.stringify(saved), /203\.0\.113\.7/, 'IP не зберігається відкрито');
  });

  test('ті самі правила, що в браузері: помилки по полях', async () => {
    const res = await call('POST', '/contact', {
      body: { name: '<script>', email: 'nope', phone: '123', message: 'коротко', consent: false },
    });
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['consent', 'email', 'message', 'name', 'phone']);
  });

  test('неправильні типи полів не ламають сервер', async () => {
    const res = await call('POST', '/contact', { body: { name: 42, email: ['x'], phone: null, message: {}, consent: 'yes' } });
    assert.equal(res.status, 422);
  });

  test('бот, що заповнив поле-пастку, бачить «успіх», але нічого не зберігається', async () => {
    const res = await call('POST', '/contact', { body: { ...contact, website: 'http://spam.example' } });
    assert.equal(res.status, 201);
    assert.equal((await store.list('messages/')).length, 0);
  });

  test('Content-Type, JSON і розмір тіла', async () => {
    assert.equal((await call('POST', '/contact', { raw: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
    assert.equal((await call('POST', '/contact', { raw: '{oops', headers: { 'content-type': 'application/json' } })).body.error.code, 'bad_json');
    assert.equal((await call('POST', '/contact', { raw: '[1,2]', headers: { 'content-type': 'application/json' } })).status, 400);
    const huge = JSON.stringify({ ...contact, message: 'а'.repeat(20_000) });
    assert.equal((await call('POST', '/contact', { raw: huge, headers: { 'content-type': 'application/json' } })).status, 413);
  });

  test('rate limit: 5 звернень за 10 хвилин з однієї адреси', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await call('POST', '/contact', { body: contact });
      assert.equal(res.status, 201);
      assert.equal(res.headers.get('ratelimit-remaining'), String(4 - i));
    }
    const blocked = await call('POST', '/contact', { body: contact });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);

    assert.equal((await call('POST', '/contact', { body: contact, ip: '198.51.100.1' })).status, 201, 'інша адреса не заблокована');
    now += 10 * 60 * 1000;
    assert.equal((await call('POST', '/contact', { body: contact })).status, 201, 'після вікна ліміт скидається');
  });

  test('Idempotency-Key: повтор не створює дубль, інше тіло — 409', async () => {
    const headers = { 'idempotency-key': 'form-attempt-0001' };
    const a = await call('POST', '/contact', { body: contact, headers });
    const b = await call('POST', '/contact', { body: contact, headers });
    assert.equal(a.body.data.id, b.body.data.id);
    assert.equal((await store.list('messages/')).length, 1);
    const c = await call('POST', '/contact', { body: { ...contact, message: 'Зовсім інше повідомлення для перевірки.' }, headers });
    assert.equal(c.status, 409);
    assert.equal((await call('POST', '/contact', { body: contact, headers: { 'idempotency-key': 'bad key!' } })).status, 400);
  });
});

describe('відгуки й модерація', () => {
  test('новий відгук чекає модерації і не видний публічно', async () => {
    const before = await call('GET', '/routes/hoverla/reviews');
    const res = await call('POST', '/routes/hoverla/reviews', { body: review });
    assert.equal(res.status, 202);
    assert.equal(res.body.data.status, 'pending');
    const after = await call('GET', '/routes/hoverla/reviews');
    assert.equal(after.body.meta.total, before.body.meta.total);
  });

  test('схвалення показує відгук і оновлює рейтинг; відхилення — прибирає', async () => {
    const before = (await call('GET', '/routes/hoverla')).body.data.rating;
    const { body } = await call('POST', '/routes/hoverla/reviews', { body: { ...review, rating: 1 } });

    const approved = await call('PATCH', `/admin/reviews/${body.data.id}`, { body: { status: 'approved' }, headers: asAdmin });
    assert.equal(approved.body.data.status, 'approved');
    const list = await call('GET', '/routes/hoverla/reviews');
    assert.equal(list.body.data[0].id, body.data.id, 'новіші — першими');
    assert.equal(list.body.data[0].client, undefined, 'службові поля не віддаються');
    const mid = (await call('GET', '/routes/hoverla')).body.data.rating;
    assert.equal(mid.count, before.count + 1);
    assert.ok(mid.average < before.average);

    await call('PATCH', `/admin/reviews/${body.data.id}`, { body: { status: 'rejected' }, headers: asAdmin });
    assert.deepEqual((await call('GET', '/routes/hoverla')).body.data.rating, before);
  });

  test('видалення відгуку перераховує рейтинг', async () => {
    const { body } = await call('POST', '/routes/synevyr/reviews', { body: review });
    await call('PATCH', `/admin/reviews/${body.data.id}`, { body: { status: 'approved' }, headers: asAdmin });
    const del = await call('DELETE', `/admin/reviews/${body.data.id}`, { headers: asAdmin });
    assert.equal(del.status, 204);
    assert.equal((await call('DELETE', `/admin/reviews/${body.data.id}`, { headers: asAdmin })).status, 404);
    assert.equal((await store.get('aggregates/ratings')).synevyr, undefined);
  });

  test('сортування каталогу за рейтингом враховує нові відгуки', async () => {
    const target = 'kamianka';
    for (let i = 0; i < 3; i += 1) {
      const { body } = await call('POST', `/routes/${target}/reviews`, { body: { ...review, rating: 5 }, ip: `10.0.0.${i}` });
      await call('PATCH', `/admin/reviews/${body.data.id}`, { body: { status: 'approved' }, headers: asAdmin });
    }
    const res = await call('GET', '/routes?sort=rating&limit=1');
    assert.equal(res.body.data[0].id, target, 'за рівної оцінки вище той, у кого більше відгуків');
    assert.deepEqual(res.body.data[0].rating, { average: 5, count: 3 });
  });

  test('валідація відгуку і неіснуючий маршрут', async () => {
    const bad = await call('POST', '/routes/hoverla/reviews', { body: { name: 'Т', rating: 6, text: 'коротко' } });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['name', 'rating', 'text']);
    assert.equal((await call('POST', '/routes/hoverla/reviews', { body: { ...review, rating: 4.5 } })).status, 422);
    assert.equal((await call('POST', '/routes/nowhere/reviews', { body: review })).status, 404);
  });

  test('добірка для головної — лише схвалені з оцінкою 4+', async () => {
    const low = await call('POST', '/routes/hoverla/reviews', { body: { ...review, rating: 2 } });
    await call('PATCH', `/admin/reviews/${low.body.data.id}`, { body: { status: 'approved' }, headers: asAdmin });
    await call('POST', '/routes/hoverla/reviews', { body: { ...review, rating: 5 }, ip: '10.1.1.1' }); // не схвалений
    const res = await call('GET', '/reviews/featured?limit=20');
    assert.ok(res.body.data.every((r) => r.rating >= 4));
    assert.ok(!res.body.data.some((r) => r.id === low.body.data.id));
  });
});

describe('плани походу', () => {
  test('quote рахує на сервері так само, як конструктор', async () => {
    const res = await call('POST', '/plans/quote', { body: trip });
    assert.equal(res.status, 200);
    // 450×3×2 + 400×2×2 + 700×2 = 2700 + 1600 + 1400
    assert.equal(res.body.data.trip.total, 5700);
    assert.equal(res.body.data.trip.perPerson, 2850);
    assert.ok(res.body.data.suggestions.routes.length > 0);
  });

  test('збереження за коротким посиланням і перегляд', async () => {
    const created = await call('POST', '/plans', { body: { ...trip, total: 1 } }); // підкинута сума ігнорується
    assert.equal(created.status, 201);
    const { id, share } = created.body.data;
    assert.match(id, /^[0-9A-Za-z]{8}$/);
    assert.equal(share, `/planner.html?plan=${id}`);
    assert.equal(created.headers.get('location'), `/api/plans/${id}`);
    assert.equal(created.body.data.trip.total, 5700);

    const read = await call('GET', `/plans/${id}`);
    assert.equal(read.body.data.input.days, 3);
    assert.equal(read.body.data.views, 1);
    assert.equal(read.body.data.client, undefined);
    assert.equal((await call('GET', `/plans/${id}`)).body.data.views, 2);
  });

  test('сервер відхиляє невідомі значення, а не підставляє типові', async () => {
    const res = await call('POST', '/plans', { body: { region: 'mars', days: '0', people: 99, difficulty: 'extreme', stay: 'castle', extras: ['jetpack'] } });
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['days', 'difficulty', 'extras', 'people', 'region', 'stay']);
  });

  test('неіснуючий або некоректний id — 404', async () => {
    assert.equal((await call('GET', '/plans/AAAAAAAA')).status, 404);
    assert.equal((await call('GET', '/plans/..%2F..%2Fsecret')).status, 404);
  });
});

describe('адмін-API', () => {
  test('без токена — 401, з чужим — 401, без ADMIN_TOKEN на сервері — 503', async () => {
    assert.equal((await call('GET', '/admin/stats')).status, 401);
    const wrong = await call('GET', '/admin/stats', { headers: { authorization: 'Bearer wrong' } });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('www-authenticate'), 'Bearer');
    setup({ ADMIN_TOKEN: '' });
    assert.equal((await call('GET', '/admin/stats', { headers: asAdmin })).status, 503);
  });

  test('робота зі зверненнями: список, фільтр, статус, видалення', async () => {
    const { body } = await call('POST', '/contact', { body: contact });
    now += 1000;
    await call('POST', '/contact', { body: { ...contact, name: 'Ігор' } });

    const all = await call('GET', '/admin/messages', { headers: asAdmin });
    assert.equal(all.body.meta.total, 2);
    assert.equal(all.body.data[0].name, 'Ігор', 'новіші — першими');

    const patched = await call('PATCH', `/admin/messages/${body.data.id}`, { body: { status: 'answered' }, headers: asAdmin });
    assert.equal(patched.body.data.status, 'answered');
    assert.equal((await call('PATCH', `/admin/messages/${body.data.id}`, { body: { status: 'lost' }, headers: asAdmin })).status, 422);

    const answered = await call('GET', '/admin/messages?status=answered', { headers: asAdmin });
    assert.equal(answered.body.meta.total, 1);

    const stats = await call('GET', '/admin/stats', { headers: asAdmin });
    assert.deepEqual(stats.body.data.messages, { new: 1, answered: 1, archived: 0 });

    assert.equal((await call('DELETE', `/admin/messages/${body.data.id}`, { headers: asAdmin })).status, 204);
    assert.equal((await call('GET', `/admin/messages/${body.data.id}`, { headers: asAdmin })).status, 404);
  });

  test('черга модерації', async () => {
    await call('POST', '/routes/hoverla/reviews', { body: review });
    const pending = await call('GET', '/admin/reviews?status=pending', { headers: asAdmin });
    assert.equal(pending.body.meta.total, 1);
    assert.ok(pending.body.data[0].client, 'модератор бачить хеш клієнта');
    assert.equal((await call('GET', '/admin/reviews?status=whatever', { headers: asAdmin })).status, 422);
  });

  test('перебір токена обмежено лімітом', async () => {
    let last;
    for (let i = 0; i < 121; i += 1) last = await call('GET', '/admin/stats', { headers: { authorization: `Bearer guess-${i}` } });
    assert.equal(last.status, 429);
  });
});

test('newId: потрібна довжина, лише base62, без повторів', () => {
  const ids = new Set(Array.from({ length: 2000 }, () => newId()));
  assert.equal(ids.size, 2000);
  for (const id of ids) assert.match(id, /^[0-9A-Za-z]{12}$/);
});
