// Звернення з форми «Напиши нам».
// Ключ: messages/{id}. Персональні дані бачить лише адміністратор (Bearer-токен);
// у логи й аналітику вони не потрапляють.

import { errors } from '../lib/http.js';
import { newId } from '../lib/security.js';
import { getMany } from '../lib/store.js';
import { paginate } from '../lib/validation.js';

export class MessagesService {
  constructor(store, clock) {
    this.store = store;
    this.clock = clock;
  }

  async create(values, client) {
    const { consent, ...fields } = values;
    const now = new Date(this.clock()).toISOString();
    const message = { id: newId(), ...fields, consentAt: consent ? now : null, status: 'new', createdAt: now, updatedAt: now, client };
    await this.store.set(`messages/${message.id}`, message);
    return message;
  }

  async list(status, paging) {
    const keys = await this.store.list('messages/');
    const items = (await getMany(this.store, keys))
      .filter((m) => !status || m.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const page = paginate(items, paging);
    return { data: page.items, meta: page.meta };
  }

  async get(id) {
    const message = await this.store.get(`messages/${id}`);
    if (!message) throw errors.notFound('Звернення не знайдено.');
    return message;
  }

  async setStatus(id, status) {
    const message = await this.get(id);
    const updated = { ...message, status, updatedAt: new Date(this.clock()).toISOString() };
    await this.store.set(`messages/${id}`, updated);
    return updated;
  }

  /** Право на видалення персональних даних: прибирає звернення повністю. */
  async remove(id) {
    await this.get(id);
    await this.store.delete(`messages/${id}`);
  }

  async counts() {
    const all = await getMany(this.store, await this.store.list('messages/'));
    return all.reduce((acc, m) => ({ ...acc, [m.status]: (acc[m.status] || 0) + 1 }), { new: 0, answered: 0, archived: 0 });
  }
}
