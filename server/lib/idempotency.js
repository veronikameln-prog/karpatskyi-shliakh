// Ідемпотентні POST: клієнт надсилає заголовок Idempotency-Key (наприклад, UUID на кожну спробу відправки форми).
// Якщо мережа обірвалась і браузер повторив запит — сервер не створить дубль, а поверне першу відповідь.
// Той самий ключ з іншим тілом — 409 (помилка клієнта, а не повтор).

import { errors } from './http.js';
import { sha256 } from './security.js';

const TTL_MS = 24 * 60 * 60 * 1000;
const KEY_RE = /^[\w-]{8,128}$/;

export async function withIdempotency(store, request, { scope, client, body, now }, run) {
  const header = request.headers.get('idempotency-key');
  if (!header) return run();
  if (!KEY_RE.test(header)) throw errors.badRequest('Idempotency-Key: 8–128 символів [A-Za-z0-9_-].');

  // Ключ прив'язаний до клієнта: чужий ключ не дасть прочитати чужу відповідь
  const key = `idempotency/${scope}/${sha256(`${client}:${header}`).slice(0, 32)}`;
  const fingerprint = sha256(JSON.stringify(body));
  const saved = await store.get(key);

  if (saved && now - saved.at < TTL_MS) {
    if (saved.fingerprint !== fingerprint) throw errors.conflict('Цей Idempotency-Key уже використано з іншими даними.');
    return { ...saved.result, replayed: true };
  }

  const result = await run();
  await store.set(key, { at: now, fingerprint, result });
  return result;
}
