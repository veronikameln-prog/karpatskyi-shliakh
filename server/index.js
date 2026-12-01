// Точка складання застосунку для конкретного середовища.

import data from '../data/data.json' with { type: 'json' };
import { createApp } from './app.js';
import { BlobsStore, FileStore, MemoryStore } from './lib/store.js';

/**
 * @param {'blobs'|'file'|'memory'} kind
 * @param {object} env  змінні середовища (process.env або Netlify.env)
 */
export async function buildApp(kind, env = {}, options = {}) {
  let store;
  if (kind === 'blobs') store = await BlobsStore.create();
  else if (kind === 'file') store = new FileStore(options.dir || '.data');
  else store = new MemoryStore();
  return createApp({ store, data, env, storage: kind, ...options });
}
