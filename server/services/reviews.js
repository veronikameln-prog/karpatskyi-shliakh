// Відгуки до маршрутів з премодерацією і рейтинг маршрутів.
//
// Ключі у сховищі:
//   reviews/{routeId}/{id}  — відгук { id, routeId, name, rating, text, status, createdAt, moderatedAt, client }
//   aggregates/ratings      — { [routeId]: { count, sum } } лише за схваленими відгуками
//
// Рейтинг — денормалізований агрегат: щоб каталог не читав усі відгуки на кожен запит.
// Його не «інкрементуємо», а перераховуємо для маршруту з нуля після кожної модерації —
// так агрегат самовідновлюється навіть після збою посеред запису.

import { errors } from '../lib/http.js';
import { newId } from '../lib/security.js';
import { getMany } from '../lib/store.js';
import { paginate } from '../lib/validation.js';

const RATINGS_KEY = 'aggregates/ratings';
export const NO_RATING = Object.freeze({ average: null, count: 0 });

export class RatingsService {
  constructor(store, seedReviews) {
    this.store = store;
    this.seed = seedReviews; // демонстраційні відгуки з data.json — вважаються схваленими
  }

  /** { routeId: { average, count } } */
  async all() {
    const stored = (await this.store.get(RATINGS_KEY)) || {};
    const totals = {};
    for (const r of this.seed) {
      totals[r.route] ??= { count: 0, sum: 0 };
      totals[r.route].count += 1;
      totals[r.route].sum += r.rating;
    }
    for (const [routeId, { count, sum }] of Object.entries(stored)) {
      totals[routeId] ??= { count: 0, sum: 0 };
      totals[routeId].count += count;
      totals[routeId].sum += sum;
    }
    return Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, { average: Math.round((t.sum / t.count) * 10) / 10, count: t.count }]));
  }

  async recompute(routeId) {
    const keys = await this.store.list(`reviews/${routeId}/`);
    const approved = (await getMany(this.store, keys)).filter((r) => r.status === 'approved');
    const aggregates = (await this.store.get(RATINGS_KEY)) || {};
    if (approved.length) aggregates[routeId] = { count: approved.length, sum: approved.reduce((s, r) => s + r.rating, 0) };
    else delete aggregates[routeId];
    await this.store.set(RATINGS_KEY, aggregates);
  }
}

const publicView = ({ id, routeId, name, rating, text, createdAt }) => ({ id, routeId, name, rating, text, createdAt });

export class ReviewsService {
  constructor(store, ratings, seedReviews, clock) {
    this.store = store;
    this.ratings = ratings;
    this.clock = clock;
    // Демо-відгуки отримують стабільні id і дату запуску проєкту
    this.seed = seedReviews.map((r, i) => ({
      id: `seed-${i + 1}`, routeId: r.route, name: r.name, rating: r.rating, text: r.text,
      createdAt: '2026-05-01T00:00:00.000Z', status: 'approved', seed: true,
    }));
  }

  async create(routeId, values, client) {
    const review = {
      id: newId(),
      routeId,
      ...values,
      status: 'pending',
      createdAt: new Date(this.clock()).toISOString(),
      moderatedAt: null,
      client, // хеш IP — щоб модератор бачив серії з однієї адреси
    };
    await this.store.set(`reviews/${routeId}/${review.id}`, review);
    return review;
  }

  /** Схвалені відгуки маршруту, новіші — вище. */
  async listApproved(routeId, paging) {
    const keys = await this.store.list(`reviews/${routeId}/`);
    const stored = (await getMany(this.store, keys)).filter((r) => r.status === 'approved');
    const all = [...stored, ...this.seed.filter((r) => r.routeId === routeId)]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(publicView);
    const page = paginate(all, paging);
    return { data: page.items, meta: { ...page.meta, rating: (await this.ratings.all())[routeId] ?? NO_RATING } };
  }

  /** Добірка для головної: найсвіжіші схвалені відгуки з оцінкою 4+. */
  async featured(limit) {
    const keys = await this.store.list('reviews/');
    const stored = (await getMany(this.store, keys)).filter((r) => r.status === 'approved' && r.rating >= 4);
    return [...stored, ...this.seed]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(publicView);
  }

  // ---------- Модерація ----------

  async listForAdmin(status, paging) {
    const keys = await this.store.list('reviews/');
    const items = (await getMany(this.store, keys))
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const page = paginate(items, paging);
    return { data: page.items, meta: page.meta };
  }

  async #find(id) {
    const [key] = (await this.store.list('reviews/')).filter((k) => k.endsWith(`/${id}`));
    if (!key) throw errors.notFound('Відгук не знайдено.');
    return { key, review: await this.store.get(key) };
  }

  async setStatus(id, status) {
    const { key, review } = await this.#find(id);
    if (review.status === status) return review; // ідемпотентно: повторне схвалення нічого не ламає
    const updated = { ...review, status, moderatedAt: new Date(this.clock()).toISOString() };
    await this.store.set(key, updated);
    await this.ratings.recompute(review.routeId);
    return updated;
  }

  async remove(id) {
    const { key, review } = await this.#find(id);
    await this.store.delete(key);
    await this.ratings.recompute(review.routeId);
  }

  async counts() {
    const keys = await this.store.list('reviews/');
    const all = await getMany(this.store, keys);
    return all.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), { pending: 0, approved: 0, rejected: 0 });
  }
}
