// Сховище «ключ → JSON-документ» з однаковим інтерфейсом для трьох середовищ:
//   BlobsStore  — Netlify Blobs у продакшені (без окремої БД і без секретів у коді);
//   FileStore   — тека .data/ для локальної розробки (npm run dev);
//   MemoryStore — пам'ять процесу для автотестів.
// Ключі мають вигляд «колекція/…/id», тому list(prefix) дає всі документи колекції.
//
// Інтерфейс: get(key) → obj|null · set(key, obj) · delete(key) · list(prefix) → string[]

import { mkdir, readFile, writeFile, readdir, rm, rename } from 'node:fs/promises';
import { join } from 'node:path';

export class MemoryStore {
  #map = new Map();

  async get(key) {
    const raw = this.#map.get(key);
    return raw === undefined ? null : JSON.parse(raw); // копія, щоб виклики не ділили об'єкти
  }
  async set(key, value) {
    this.#map.set(key, JSON.stringify(value));
  }
  async delete(key) {
    this.#map.delete(key);
  }
  async list(prefix = '') {
    return [...this.#map.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

export class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.ready = mkdir(dir, { recursive: true });
  }
  #file(key) {
    return join(this.dir, `${encodeURIComponent(key)}.json`);
  }
  async get(key) {
    await this.ready;
    try {
      return JSON.parse(await readFile(this.#file(key), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  async set(key, value) {
    await this.ready;
    // запис у тимчасовий файл і перейменування — читач ніколи не побачить половину документа
    const tmp = `${this.#file(key)}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(value));
    await rename(tmp, this.#file(key));
  }
  async delete(key) {
    await rm(this.#file(key), { force: true });
  }
  async list(prefix = '') {
    await this.ready;
    return (await readdir(this.dir))
      .filter((f) => f.endsWith('.json'))
      .map((f) => decodeURIComponent(f.slice(0, -5)))
      .filter((k) => k.startsWith(prefix))
      .sort();
  }
}

export class BlobsStore {
  /** @param {import('@netlify/blobs').Store} store */
  constructor(store) {
    this.store = store;
  }
  static async create(name = 'karpatskyi-shliakh') {
    const { getStore } = await import('@netlify/blobs');
    // strong — щоб щойно записаний відгук чи лічильник ліміту одразу читався в наступному запиті
    return new BlobsStore(getStore({ name, consistency: 'strong' }));
  }
  async get(key) {
    return (await this.store.get(key, { type: 'json' })) ?? null;
  }
  async set(key, value) {
    await this.store.setJSON(key, value);
  }
  async delete(key) {
    await this.store.delete(key);
  }
  async list(prefix = '') {
    const { blobs } = await this.store.list({ prefix });
    return blobs.map((b) => b.key).sort();
  }
}

/** Читає кілька документів паралельно, пропускаючи ті, що зникли між list() і get(). */
export async function getMany(store, keys) {
  const docs = await Promise.all(keys.map((k) => store.get(k)));
  return docs.filter(Boolean);
}
