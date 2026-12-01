// REST API «Карпатського шляху».
// createApp() збирає залежності (сховище, дані, годинник, логер, налаштування) і повертає
// handle(Request) → Response. Ніяких глобальних змінних: у тестах — MemoryStore і фіксований час,
// локально — FileStore, на Netlify — Blobs. Повний список ендпойнтів — docs/openapi.yaml.

import { Router } from './lib/router.js';
import { HttpError, errors, json, cachedJson, errorResponse, readJson } from './lib/http.js';
import { hashIp, newId, rateLimit, requireAdmin } from './lib/security.js';
import { withIdempotency } from './lib/idempotency.js';
import { isBot, parseContact, parsePlan, parsePaging, parseReview, parseStatus, parseStatusFilter } from './lib/validation.js';
import { CatalogService } from './services/catalog.js';
import { RatingsService, ReviewsService } from './services/reviews.js';
import { MessagesService } from './services/messages.js';
import { PlansService } from './services/plans.js';

export const API_PREFIX = '/api';
export const VERSION = '1.0.0';

// Ліміти на одну адресу: [запитів, за секунд]
const LIMITS = {
  contact: [5, 600],
  review: [3, 600],
  plan: [30, 600],
  admin: [120, 60],
};

const jsonLogger = {
  info: (entry) => console.log(JSON.stringify({ level: 'info', ...entry })),
  warn: (entry) => console.warn(JSON.stringify({ level: 'warn', ...entry })),
  error: (entry) => console.error(JSON.stringify({ level: 'error', ...entry })),
};

/**
 * @param {object} deps
 * @param {{get,set,delete,list}} deps.store
 * @param {{regions, routes, reviews}} deps.data   вміст data/data.json
 * @param {object} [deps.env]   ADMIN_TOKEN, IP_SALT, ALLOWED_ORIGINS (через кому)
 * @param {() => number} [deps.clock]
 * @param {typeof jsonLogger} [deps.logger]
 * @param {string} [deps.storage]  назва сховища для /health
 */
export function createApp({ store, data, env = {}, clock = Date.now, logger = jsonLogger, storage = 'unknown' }) {
  const ratings = new RatingsService(store, data.reviews || []);
  const catalog = new CatalogService(data, ratings);
  const reviews = new ReviewsService(store, ratings, data.reviews || [], clock);
  const messages = new MessagesService(store, clock);
  const plans = new PlansService(store, catalog, clock);

  const ipSalt = env.IP_SALT || 'karpatskyi-shliakh-dev-salt';
  const allowedOrigins = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

  const limit = (ctx, bucket) => {
    const [max, windowSec] = LIMITS[bucket];
    return rateLimit(store, { bucket, client: ctx.client, max, windowSec, now: clock() });
  };

  const admin = async (ctx) => {
    ctx.headers = { ...ctx.headers, ...(await limit(ctx, 'admin')) };
    requireAdmin(ctx.request, env.ADMIN_TOKEN);
  };

  const router = new Router();

  // ---------- Службові ----------
  router.get('/health', async () => json(200, { status: 'ok', version: VERSION, storage, time: new Date(clock()).toISOString() }));

  // ---------- Каталог ----------
  router.get('/regions', async ({ request }) => cachedJson(request, { data: catalog.regions() }, { maxAge: 300 }));
  router.get('/regions/:id', async ({ request, params }) => cachedJson(request, { data: catalog.region(params.id) }, { maxAge: 300 }));
  router.get('/routes', async ({ request, url }) => cachedJson(request, await catalog.listRoutes(url.searchParams)));
  router.get('/routes/:id', async ({ request, params }) => cachedJson(request, { data: await catalog.route(params.id) }, { maxAge: 0 }));

  // ---------- Відгуки ----------
  router.get('/routes/:id/reviews', async ({ request, params, url }) => {
    if (!catalog.findRoute(params.id)) throw errors.notFound('Маршрут не знайдено.');
    const paging = parsePaging(url.searchParams, { defaultLimit: 5, maxLimit: 20 });
    return cachedJson(request, await reviews.listApproved(params.id, paging), { maxAge: 0 });
  });

  router.post('/routes/:id/reviews', async (ctx) => {
    const { params } = ctx;
    if (!catalog.findRoute(params.id)) throw errors.notFound('Маршрут не знайдено.');
    const rl = await limit(ctx, 'review'); // ліміт рахуємо до розбору тіла — навіть сміттєві запити витрачають квоту
    const body = await readJson(ctx.request);
    const accepted = (review) => json(202, {
      data: { id: review.id, status: 'pending' },
      message: 'Дякуємо! Відгук з\'явиться на сайті після перевірки модератором.',
    }, rl);

    if (isBot(body)) {
      ctx.log.spam = true;
      return accepted({ id: newId() }); // бот бачить «успіх» і не підлаштовується
    }
    const values = parseReview(body);
    const result = await withIdempotency(store, ctx.request, { scope: 'review', client: ctx.client, body, now: clock() }, async () => {
      const review = await reviews.create(params.id, values, ctx.client);
      return { id: review.id };
    });
    return accepted(result);
  });

  router.get('/reviews/featured', async ({ request, url }) => {
    const { limit: n } = parsePaging(url.searchParams, { defaultLimit: 8, maxLimit: 20 });
    return cachedJson(request, { data: await reviews.featured(n) }, { maxAge: 60 });
  });

  // ---------- Форма зв'язку ----------
  router.post('/contact', async (ctx) => {
    const rl = await limit(ctx, 'contact');
    const body = await readJson(ctx.request);
    const created = ({ id, createdAt }) => json(201, { data: { id, createdAt }, message: 'Повідомлення отримано. Відповімо протягом доби.' }, rl);

    if (isBot(body)) {
      ctx.log.spam = true;
      return created({ id: newId(), createdAt: new Date(clock()).toISOString() });
    }
    const values = parseContact(body);
    const result = await withIdempotency(store, ctx.request, { scope: 'contact', client: ctx.client, body, now: clock() }, async () => {
      const message = await messages.create(values, ctx.client);
      return { id: message.id, createdAt: message.createdAt };
    });
    return created(result);
  });

  // ---------- Плани походу ----------
  router.post('/plans/quote', async (ctx) => {
    const body = await readJson(ctx.request);
    return json(200, { data: plans.quote(parsePlan(body, catalog.regionIds)) });
  });

  router.post('/plans', async (ctx) => {
    const rl = await limit(ctx, 'plan');
    const body = await readJson(ctx.request);
    const values = parsePlan(body, catalog.regionIds);
    const result = await withIdempotency(store, ctx.request, { scope: 'plan', client: ctx.client, body, now: clock() }, async () => {
      const { client, ...plan } = await plans.create(values, ctx.client);
      return plan;
    });
    const share = `/planner.html?plan=${result.id}`;
    return json(201, { data: { ...result, share } }, { ...rl, Location: `${API_PREFIX}/plans/${result.id}` });
  });

  router.get('/plans/:id', async ({ params }) => json(200, { data: await plans.get(params.id) }));

  // ---------- Адміністрування (Authorization: Bearer <ADMIN_TOKEN>) ----------
  router.get('/admin/stats', async (ctx) => {
    await admin(ctx);
    const [m, r, p] = await Promise.all([messages.counts(), reviews.counts(), plans.count()]);
    return json(200, { data: { messages: m, reviews: r, plans: p } }, ctx.headers);
  });

  router.get('/admin/messages', async (ctx) => {
    await admin(ctx);
    const status = parseStatusFilter(ctx.url.searchParams.get('status'), 'messages');
    return json(200, await messages.list(status, parsePaging(ctx.url.searchParams, { defaultLimit: 20, maxLimit: 100 })), ctx.headers);
  });
  router.get('/admin/messages/:id', async (ctx) => {
    await admin(ctx);
    return json(200, { data: await messages.get(ctx.params.id) }, ctx.headers);
  });
  router.patch('/admin/messages/:id', async (ctx) => {
    await admin(ctx);
    const status = parseStatus(await readJson(ctx.request), 'messages');
    return json(200, { data: await messages.setStatus(ctx.params.id, status) }, ctx.headers);
  });
  router.delete('/admin/messages/:id', async (ctx) => {
    await admin(ctx);
    await messages.remove(ctx.params.id);
    return json(204, null, ctx.headers);
  });

  router.get('/admin/reviews', async (ctx) => {
    await admin(ctx);
    const status = parseStatusFilter(ctx.url.searchParams.get('status'), 'reviews');
    return json(200, await reviews.listForAdmin(status, parsePaging(ctx.url.searchParams, { defaultLimit: 20, maxLimit: 100 })), ctx.headers);
  });
  router.patch('/admin/reviews/:id', async (ctx) => {
    await admin(ctx);
    const status = parseStatus(await readJson(ctx.request), 'reviews');
    return json(200, { data: await reviews.setStatus(ctx.params.id, status) }, ctx.headers);
  });
  router.delete('/admin/reviews/:id', async (ctx) => {
    await admin(ctx);
    await reviews.remove(ctx.params.id);
    return json(204, null, ctx.headers);
  });

  // ---------- CORS ----------
  const corsHeaders = (request) => {
    const origin = request.headers.get('origin');
    if (!origin || !allowedOrigins.includes(origin)) return {};
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Expose-Headers': 'ETag, Location, Retry-After, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, X-Request-Id',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    };
  };

  /**
   * @param {Request} request
   * @param {{ ip?: string }} [meta]  IP клієнта (Netlify: context.ip)
   */
  return async function handle(request, meta = {}) {
    const started = clock();
    const requestId = request.headers.get('x-request-id')?.slice(0, 64) || newId(16);
    const url = new URL(request.url);
    const path = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : url.pathname;
    const log = { requestId, method: request.method, path };

    let response;
    try {
      if (request.method === 'OPTIONS') {
        response = new Response(null, { status: 204 });
      } else {
        const found = router.match(request.method, path);
        if (!found) throw errors.notFound('Такого ендпойнту немає. Перелік — у docs/openapi.yaml.');
        if (found.allow) throw errors.methodNotAllowed(found.allow);
        const ctx = { request, url, params: found.params, client: hashIp(meta.ip, ipSalt), headers: {}, log };
        response = await found.handler(ctx);
        if (request.method === 'HEAD') response = new Response(null, response);
      }
    } catch (error) {
      if (!(error instanceof HttpError)) {
        logger.error({ ...log, msg: 'unhandled', error: error.message, stack: error.stack });
        error = new HttpError(500, 'internal', 'Щось пішло не так на сервері. Спробуй ще раз.');
      }
      response = errorResponse(error, requestId);
    }

    response.headers.set('X-Request-Id', requestId);
    for (const [k, v] of Object.entries(corsHeaders(request))) response.headers.set(k, v);
    // Тіла запитів і персональні дані в лог не пишемо — лише метадані
    logger.info({ ...log, status: response.status, ms: clock() - started });
    return response;
  };
}
