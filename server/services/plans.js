// Збережені плани походу: результат конструктора за коротким посиланням (planner.html?plan=…).
// Вартість рахує сервер тією ж функцією calculateTrip, що й браузер, — клієнтській сумі не довіряємо.
// Ключ: plans/{id}.

import { errors } from '../lib/http.js';
import { newId } from '../lib/security.js';
import { calculateTrip, matchRoutes, PRICES } from '../../src/js/planner-calc.js';

export class PlansService {
  constructor(store, catalog, clock) {
    this.store = store;
    this.catalog = catalog;
    this.clock = clock;
  }

  #build(values) {
    const trip = calculateTrip(values);
    const { routes, relaxed } = matchRoutes(this.catalog.data.routes, values);
    return { trip, suggestions: { relaxed, routes: routes.slice(0, 4).map((r) => r.id) } };
  }

  /** Розрахунок без збереження (POST /plans/quote) — та сама логіка, що в конструкторі. */
  quote(values) {
    return { input: values, ...this.#build(values), prices: PRICES };
  }

  async create(values, client) {
    const plan = {
      id: newId(8),
      input: values,
      ...this.#build(values),
      pricesVersion: PRICES, // фіксуємо ціни на момент збереження: зміниться прайс — старий план не «попливе»
      createdAt: new Date(this.clock()).toISOString(),
      views: 0,
      client,
    };
    await this.store.set(`plans/${plan.id}`, plan);
    return plan;
  }

  async get(id) {
    if (!/^[0-9A-Za-z]{8}$/.test(id)) throw errors.notFound('План не знайдено.');
    const plan = await this.store.get(`plans/${id}`);
    if (!plan) throw errors.notFound('План не знайдено.');
    // Лічильник переглядів — орієнтовний (без транзакцій), для статистики цього досить
    await this.store.set(`plans/${id}`, { ...plan, views: plan.views + 1 });
    const { client, ...publicPlan } = plan;
    return { ...publicPlan, views: plan.views + 1 };
  }

  async count() {
    return (await this.store.list('plans/')).length;
  }
}
