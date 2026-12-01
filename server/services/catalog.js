// Каталог: регіони й маршрути з data/data.json + рейтинг із відгуків.
// Довідник маршрутів змінюється разом із кодом (через git), тому лежить у файлі, а не в сховищі;
// мінливі дані (відгуки, рейтинги) — у сховищі.

import { errors } from '../lib/http.js';
import { parsePaging, paginate } from '../lib/validation.js';
import { estimatePerPerson } from '../../src/js/planner-calc.js';
import { NO_RATING } from './reviews.js';

const SORTS = {
  popular: (a, b) => b.popularity - a.popularity,
  rating: (a, b) => (b.rating.average ?? 0) - (a.rating.average ?? 0) || b.rating.count - a.rating.count || b.popularity - a.popularity,
  'days-asc': (a, b) => a.days - b.days || b.popularity - a.popularity,
  'distance-asc': (a, b) => a.distanceKm - b.distanceKm,
  'distance-desc': (a, b) => b.distanceKm - a.distanceKm,
  'price-asc': (a, b) => a.pricePerPerson - b.pricePerPerson,
};

// Для списку не потрібні важкі поля сторінки маршруту
const SUMMARY_FIELDS = ['id', 'name', 'region', 'difficulty', 'days', 'distanceKm', 'gainM', 'peakM', 'start', 'popularity', 'image', 'subtitle'];
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));

export class CatalogService {
  constructor(data, ratings) {
    this.data = data;
    this.ratings = ratings; // RatingsService
    this.regionIds = data.regions.map((r) => r.id);
  }

  regions() {
    return this.data.regions.map((region) => ({
      ...region,
      routesCount: this.data.routes.filter((r) => r.region === region.id).length,
    }));
  }

  region(id) {
    const region = this.data.regions.find((r) => r.id === id);
    if (!region) throw errors.notFound('Регіон не знайдено.');
    return { ...region, routes: this.data.routes.filter((r) => r.region === id).map((r) => pick(r, SUMMARY_FIELDS)) };
  }

  findRoute(id) {
    return this.data.routes.find((r) => r.id === id) || null;
  }

  async route(id) {
    const route = this.findRoute(id);
    if (!route) throw errors.notFound('Маршрут не знайдено.');
    const ratings = await this.ratings.all();
    return { ...route, pricePerPerson: estimatePerPerson(route), rating: ratings[id] ?? NO_RATING };
  }

  /**
   * GET /routes?q=&region=&difficulty=easy,medium&days=1-3&sort=&page=&limit=
   * Невідомі значення фільтрів — 422, щоб помилка в клієнті не перетворювалась на «нічого не знайдено».
   */
  async listRoutes(params) {
    const fieldErrors = {};
    const list = (name, allowed) => {
      const raw = params.get(name);
      if (!raw) return null;
      const values = raw.split(',').map((v) => v.trim()).filter(Boolean);
      const bad = values.filter((v) => !allowed.includes(v));
      if (bad.length) fieldErrors[name] = `Невідомі значення: ${bad.join(', ')}.`;
      return values;
    };
    const regions = list('region', this.regionIds);
    const difficulties = list('difficulty', ['easy', 'medium', 'hard']);
    const sort = params.get('sort') || 'popular';
    if (!SORTS[sort]) fieldErrors.sort = `Допустимо: ${Object.keys(SORTS).join(', ')}.`;

    let days = null;
    const rawDays = params.get('days');
    if (rawDays) {
      const m = /^(\d+)(?:-(\d+))?$/.exec(rawDays);
      if (!m) fieldErrors.days = 'Формат: 2 або 1-3.';
      else days = { min: Number(m[1]), max: Number(m[2] ?? m[1]) };
    }
    const q = (params.get('q') || '').trim().toLocaleLowerCase('uk').slice(0, 60);

    let paging;
    try {
      paging = parsePaging(params, { defaultLimit: 12, maxLimit: 50 });
    } catch (error) {
      Object.assign(fieldErrors, error.fields);
    }
    if (Object.keys(fieldErrors).length) throw errors.validation(fieldErrors);

    const ratings = await this.ratings.all();
    const regionNames = Object.fromEntries(this.data.regions.map((r) => [r.id, r.name]));

    const routes = this.data.routes
      .filter((r) => !regions || regions.includes(r.region))
      .filter((r) => !difficulties || difficulties.includes(r.difficulty))
      .filter((r) => !days || (r.days >= days.min && r.days <= days.max))
      .filter((r) => !q || [r.name, r.description, regionNames[r.region], ...(r.highlights || [])].join(' ').toLocaleLowerCase('uk').includes(q))
      .map((r) => ({ ...pick(r, SUMMARY_FIELDS), pricePerPerson: estimatePerPerson(r), rating: ratings[r.id] ?? NO_RATING }))
      .sort(SORTS[sort]);

    const { items, meta } = paginate(routes, paging);
    return { data: items, meta: { ...meta, sort } };
  }
}
