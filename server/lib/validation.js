// Серверна перевірка вхідних даних.
// Правила для імені, email, телефону й параметрів походу — ті самі функції, що й у браузері
// (src/js/form.js, src/js/planner-calc.js): одне джерело правди, клієнт і сервер не розійдуться.
// Браузерній перевірці сервер не довіряє: запит можна надіслати й без сайту.

import { validateField } from '../../src/js/form.js';
import { validateTrip } from '../../src/js/planner-calc.js';
import { errors } from './http.js';

const clean = (value) => (typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim() : value);
// Повідомлення лишає переноси рядків, але прибирає керівні символи
const cleanText = (value) => (typeof value === 'string' ? value.normalize('NFC').replace(/[^\P{Cc}\n\t]/gu, '').replace(/\n{3,}/g, '\n\n').trim() : value);

/** Поле-пастка для ботів: людина його не бачить і не заповнює. */
export const isBot = (body) => typeof body.website === 'string' && body.website.trim() !== '';

/** Кидає 422, якщо є помилки; інакше повертає очищені значення. */
function finish(fieldErrors, values) {
  if (Object.keys(fieldErrors).length) throw errors.validation(fieldErrors);
  return values;
}

export function parseContact(body) {
  const values = {
    name: clean(body.name),
    email: clean(body.email)?.toLowerCase?.(),
    phone: typeof body.phone === 'string' ? body.phone.replace(/[\s()-]/g, '') : body.phone,
    message: cleanText(body.message),
    consent: body.consent === true,
  };
  const fieldErrors = {};
  for (const field of ['name', 'email', 'phone', 'message', 'consent']) {
    if (field !== 'consent' && typeof values[field] !== 'string') values[field] = '';
    const message = validateField(field, values[field]);
    if (message) fieldErrors[field] = message;
  }
  return finish(fieldErrors, values);
}

export const REVIEW = { textMin: 20, textMax: 800 };

export function parseReview(body) {
  const values = {
    name: typeof body.name === 'string' ? clean(body.name) : '',
    rating: body.rating,
    text: typeof body.text === 'string' ? cleanText(body.text) : '',
  };
  const fieldErrors = {};
  const nameError = validateField('name', values.name);
  if (nameError) fieldErrors.name = nameError;
  if (!Number.isInteger(values.rating) || values.rating < 1 || values.rating > 5) fieldErrors.rating = 'Оцінка — ціле число від 1 до 5.';
  if (values.text.length < REVIEW.textMin) fieldErrors.text = `Розкажи трохи більше — щонайменше ${REVIEW.textMin} символів.`;
  else if (values.text.length > REVIEW.textMax) fieldErrors.text = `Максимум ${REVIEW.textMax} символів.`;
  return finish(fieldErrors, values);
}

const STAYS = ['tent', 'hut', 'hotel'];
const EXTRAS = ['guide', 'rent', 'transfer'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

/**
 * Параметри походу. На відміну від браузера (який підставляє значення за замовчуванням),
 * сервер явно відхиляє невідомі значення — щоб у збережений план не потрапило сміття.
 */
export function parsePlan(body, regionIds) {
  const fieldErrors = {};
  const region = body.region ?? 'any';
  if (region !== 'any' && !regionIds.includes(region)) fieldErrors.region = 'Невідомий регіон.';
  if (!DIFFICULTIES.includes(body.difficulty)) fieldErrors.difficulty = 'Складність: easy, medium або hard.';
  if (!STAYS.includes(body.stay)) fieldErrors.stay = 'Ночівля: tent, hut або hotel.';
  const extras = body.extras ?? [];
  if (!Array.isArray(extras) || extras.some((x) => !EXTRAS.includes(x))) fieldErrors.extras = 'Додатково: guide, rent, transfer.';

  const { errors: tripErrors, values } = validateTrip({ ...body, region, extras: Array.isArray(extras) ? [...new Set(extras)] : [] });
  Object.assign(fieldErrors, tripErrors);
  return finish(fieldErrors, values);
}

const STATUS = {
  messages: ['new', 'answered', 'archived'],
  reviews: ['pending', 'approved', 'rejected'],
};

export function parseStatus(body, kind) {
  if (!STATUS[kind].includes(body.status)) throw errors.validation({ status: `Допустимо: ${STATUS[kind].join(', ')}.` });
  return body.status;
}

export function parseStatusFilter(value, kind) {
  if (value == null || value === '') return null;
  if (!STATUS[kind].includes(value)) throw errors.validation({ status: `Допустимо: ${STATUS[kind].join(', ')}.` });
  return value;
}

/** ?page=2&limit=6 → { page, limit } з межами; некоректні значення → 422, а не мовчазна підміна. */
export function parsePaging(params, { defaultLimit = 12, maxLimit = 50 } = {}) {
  const read = (name, fallback, min, max) => {
    const raw = params.get(name);
    if (raw == null || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) throw errors.validation({ [name]: `Ціле число від ${min} до ${max}.` });
    return n;
  };
  return { page: read('page', 1, 1, 10_000), limit: read('limit', defaultLimit, 1, maxLimit) };
}

export function paginate(items, { page, limit }) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  return {
    items: items.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total, pages, hasNext: page < pages },
  };
}
