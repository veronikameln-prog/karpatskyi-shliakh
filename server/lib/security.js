// Безпека: ідентифікатори, хеш IP, порівняння токенів, rate limiting.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { errors } from './http.js';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Випадковий id з base62 (за замовчуванням 12 символів ≈ 71 біт ентропії — не вгадати перебором). */
export function newId(length = 12) {
  const bytes = randomBytes(length * 2);
  let id = '';
  for (let i = 0; i < bytes.length && id.length < length; i += 1) {
    // відкидаємо байти ≥ 248, щоб розподіл символів був рівномірним (248 = 62 × 4)
    if (bytes[i] < 248) id += ALPHABET[bytes[i] % 62];
  }
  return id.length === length ? id : newId(length);
}

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * IP не зберігаємо у відкритому вигляді: лише сіль + SHA-256.
 * Цього досить, щоб рахувати ліміти й бачити повтори, але не відновити адресу.
 */
export function hashIp(ip, salt) {
  return sha256(`${salt}:${ip || 'unknown'}`).slice(0, 24);
}

/** Порівняння токенів за сталий час — щоб час відповіді не підказував, скільки символів збіглося. */
export function safeEqual(a, b) {
  const x = Buffer.from(sha256(String(a)));
  const y = Buffer.from(sha256(String(b)));
  return timingSafeEqual(x, y);
}

export function requireAdmin(request, adminToken) {
  if (!adminToken) throw errors.unavailable('Адмін-API вимкнено: не задано ADMIN_TOKEN.');
  const header = request.headers.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token || !safeEqual(token, adminToken)) throw errors.unauthorized();
}

/**
 * Rate limiting за схемою «фіксоване вікно»: не більше `max` запитів за `windowSec` з однієї адреси.
 * Стан лежить у тому ж сховищі, тому ліміт спільний для всіх екземплярів функції.
 * Повертає заголовки RateLimit-* для відповіді; при перевищенні кидає 429 з Retry-After.
 */
export async function rateLimit(store, { bucket, client, max, windowSec, now }) {
  const key = `ratelimit/${bucket}/${client}`;
  const nowSec = Math.floor(now / 1000);
  const state = await store.get(key);
  const fresh = !state || nowSec - state.start >= windowSec;
  const next = fresh ? { start: nowSec, count: 1 } : { start: state.start, count: state.count + 1 };
  const reset = next.start + windowSec - nowSec;

  if (next.count > max) throw errors.rateLimited(reset);
  await store.set(key, next);
  return {
    'RateLimit-Limit': String(max),
    'RateLimit-Remaining': String(max - next.count),
    'RateLimit-Reset': String(reset),
  };
}
