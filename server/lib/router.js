// Мінімальний роутер: шаблони з параметрами (/routes/:id/reviews), 404 і 405 з заголовком Allow.

export class Router {
  #routes = [];

  /** @param {string} method  @param {string} pattern  @param {Function} handler */
  add(method, pattern, handler) {
    const keys = [];
    const source = pattern
      .split('/')
      .map((part) => {
        if (part.startsWith(':')) {
          keys.push(part.slice(1));
          return '([^/]+)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.#routes.push({ method, regex: new RegExp(`^${source}/?$`), keys, handler });
    return this;
  }

  get(p, h) { return this.add('GET', p, h); }
  post(p, h) { return this.add('POST', p, h); }
  patch(p, h) { return this.add('PATCH', p, h); }
  delete(p, h) { return this.add('DELETE', p, h); }

  /**
   * @returns {{ handler, params } | { allow: string[] } | null}
   *   null — шлях невідомий (404); allow — шлях є, але не для цього методу (405).
   */
  match(method, path) {
    const allow = new Set();
    for (const route of this.#routes) {
      const found = route.regex.exec(path);
      if (!found) continue;
      const lookup = method === 'HEAD' ? 'GET' : method;
      if (route.method === lookup) {
        const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(found[i + 1])]));
        return { handler: route.handler, params };
      }
      allow.add(route.method);
    }
    if (!allow.size) return null;
    if (allow.has('GET')) allow.add('HEAD');
    allow.add('OPTIONS');
    return { allow: [...allow] };
  }
}
