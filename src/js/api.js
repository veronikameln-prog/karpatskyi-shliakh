// Клієнт REST API (/api/*): тайм-аут, єдиний формат помилок, Idempotency-Key для POST.
// Бекенд — netlify/functions/api.mjs (див. docs/07-backend.md).

export class ApiError extends Error {
  constructor(status, code, message, fields = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const OFFLINE = 'Немає зв\'язку із сервером. Перевір інтернет і спробуй ще раз.';

/** Ключ ідемпотентності: один на «спробу» відправки, щоб повтор після обриву мережі не створив дубль. */
export const newIdempotencyKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * @param {string} path  шлях без /api, наприклад '/contact'
 * @param {{ method?: string, body?: object, idempotencyKey?: string, timeout?: number }} [options]
 * @returns {Promise<any>} розібране тіло відповіді
 * @throws {ApiError}
 */
export async function api(path, { method = 'GET', body, idempotencyKey, timeout = 10000 } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'network', OFFLINE);
  } finally {
    clearTimeout(timer);
  }

  const payload = await response.json().catch(() => null);
  if (response.ok) return payload;

  const error = payload?.error;
  // Сайт відкрито як статичні файли (без бекенду) — /api повертає HTML-сторінку 404
  if (!error) throw new ApiError(response.status, 'unavailable', 'Сервіс тимчасово недоступний. Спробуй трохи згодом.');
  throw new ApiError(response.status, error.code, error.message, error.fields || null);
}
