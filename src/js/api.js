// Клієнт REST API «Карпатський шлях» (окремий репозиторій karpatskyi-shliakh-api: Express + PostgreSQL).
// Тайм-аут, єдиний формат помилок, Idempotency-Key для POST.
// Якщо API не налаштований або не відповідає, каталог працює як раніше — з data/data.json.

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

// Локально сайт ходить у сервер на 3001 (npm run dev у репозиторії API), опублікований — на Render.
// Безкоштовний Render «засинає»: перший запит після паузи може тривати до хвилини,
// тож каталог у цей час бере data.json, а форми просто чекають довше.
export const API_BASE = LOCAL_HOSTS.includes(globalThis.location?.hostname)
  ? 'http://localhost:3001'
  : 'https://karpatskyi-shliakh-api.onrender.com';

/** На сайті скрізь коротке тире, а дані й повідомлення сервера написано з довгим. */
export const shortDash = (text) => text.replaceAll('—', '–');

export class ApiError extends Error {
  constructor(status, code, message, fields = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const OFFLINE = 'Немає зв\'язку із сервером. Перевір інтернет і спробуй ще раз.';
const UNAVAILABLE = 'Сервіс тимчасово недоступний. Спробуй трохи згодом.';

/** Ключ ідемпотентності: один на «спробу» відправки, щоб повтор після обриву мережі не створив дубль. */
export const newIdempotencyKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * @param {string} path  шлях без /api, наприклад '/contact'
 * @param {{ method?: string, body?: object, idempotencyKey?: string, token?: string, timeout?: number }} [options]
 *   token — токен адмінки (заголовок Authorization: Bearer …)
 * @returns {Promise<any>} розібране тіло відповіді
 * @throws {ApiError}
 *
 * Тайм-аут 60 с: «сонний» сервер на Render прокидається до хвилини, і форма не повинна здаватися раніше.
 */
export async function api(path, { method = 'GET', body, idempotencyKey, token, timeout = 60000 } = {}) {
  if (!API_BASE) throw new ApiError(0, 'unavailable', UNAVAILABLE);

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (token) headers.Authorization = 'Bearer ' + token;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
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

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (response.ok) return payload;

  const error = payload?.error;
  if (!error) throw new ApiError(response.status, 'unavailable', UNAVAILABLE);
  throw new ApiError(response.status, error.code, shortDash(error.message), error.fields && JSON.parse(shortDash(JSON.stringify(error.fields))));
}

/** GET для каталогу з коротким тайм-аутом: є запасний data.json, тож сторінка не чекає на сервер, що «висить» */
export const apiGet = (path, { timeout = 4000 } = {}) => api(path, { timeout });
