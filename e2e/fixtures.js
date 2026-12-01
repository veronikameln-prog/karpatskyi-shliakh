// Спільне для всіх тестів: будь-яка помилка JavaScript на сторінці валить тест.
import { test as base, expect } from '@playwright/test';

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(page);
    expect(errors, 'помилки JavaScript на сторінці').toEqual([]);
  },
});

export { expect };
