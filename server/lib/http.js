// HTTP-шар: єдиний формат відповідей і помилок, читання JSON-тіла з обмеженнями.
// Працює на стандартних Web Request/Response — однаково в Netlify Functions, Node 18+ і тестах.

export class HttpError extends Error {
  /**
   * @param {number} status   HTTP-статус
   * @param {string} code     машинний код помилки (стабільний, для клієнтів)
   * @param {string} message  людське пояснення
   * @param {object} [extra]  { fields, headers, details }
   */
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = extra.fields;
    this.headers = extra.headers;
    this.details = extra.details;
  }
}

export const errors = {
  badRequest: (message, extra) => new HttpError(400, 'bad_request', message, extra),
  unauthorized: () => new HttpError(401, 'unauthorized', 'Потрібен токен адміністратора.', { headers: { 'WWW-Authenticate': 'Bearer' } }),
  notFound: (message = 'Ресурс не знайдено.') => new HttpError(404, 'not_found', message),
  methodNotAllowed: (allow) => new HttpError(405, 'method_not_allowed', 'Метод не підтримується.', { headers: { Allow: allow.join(', ') } }),
  conflict: (message) => new HttpError(409, 'conflict', message),
  payloadTooLarge: (limit) => new HttpError(413, 'payload_too_large', `Тіло запиту більше за ${limit} байт.`),
  unsupportedMediaType: () => new HttpError(415, 'unsupported_media_type', 'Очікується Content-Type: application/json.'),
  validation: (fields) => new HttpError(422, 'validation_failed', 'Перевір поля форми.', { fields }),
  rateLimited: (retryAfter) => new HttpError(429, 'rate_limited', 'Забагато запитів. Спробуй трохи згодом.', { headers: { 'Retry-After': String(retryAfter) } }),
  unavailable: (message) => new HttpError(503, 'unavailable', message),
};

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

export function json(status, body, headers = {}) {
  return new Response(status === 204 || status === 304 ? null : JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...headers },
  });
}

export function errorResponse(error, requestId) {
  const body = { error: { code: error.code, message: error.message, requestId } };
  if (error.fields) body.error.fields = error.fields;
  if (error.details) body.error.details = error.details;
  return json(error.status, body, error.headers);
}

/**
 * Читає JSON-тіло: перевіряє Content-Type, розмір (навіть якщо Content-Length збрехав) і синтаксис.
 * @returns {Promise<object>}
 */
export async function readJson(request, { limit = 16 * 1024 } = {}) {
  const type = request.headers.get('content-type') || '';
  if (!/^application\/json\b/i.test(type)) throw errors.unsupportedMediaType();

  const declared = Number(request.headers.get('content-length'));
  if (declared > limit) throw errors.payloadTooLarge(limit);

  const reader = request.body?.getReader();
  if (!reader) throw errors.badRequest('Порожнє тіло запиту.');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw errors.payloadTooLarge(limit);
    }
    chunks.push(value);
  }

  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'bad_json', 'Тіло запиту — не коректний JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw errors.badRequest('Очікується JSON-об\'єкт.');
  return data;
}

/** Слабкий ETag із тіла — для умовних GET (If-None-Match → 304). */
export async function etagFor(body) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(JSON.stringify(body)));
  return `W/"${Buffer.from(digest).toString('base64url').slice(0, 16)}"`;
}

/** Відповідь для публічних даних, які можна кешувати: ETag + Cache-Control + 304. */
export async function cachedJson(request, body, { maxAge = 60 } = {}) {
  const etag = await etagFor(body);
  // maxAge 0 — кешувати можна, але щоразу перепитувати сервер (дешево: 304 без тіла)
  const cacheControl = maxAge > 0 ? `public, max-age=${maxAge}, stale-while-revalidate=${maxAge * 5}` : 'public, no-cache';
  const headers = { ETag: etag, 'Cache-Control': cacheControl };
  const match = request.headers.get('if-none-match');
  if (match && match.split(/\s*,\s*/).includes(etag)) return json(304, null, headers);
  return json(200, body, headers);
}
