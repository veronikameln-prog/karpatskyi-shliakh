// Доступність: axe-core перевіряє кожну сторінку й відкриті стани (меню, результат конструктора)
// за WCAG 2.1 A/AA — у денній і нічній темі. Вигляд акаунта після входу перевіряє account.spec.js
// (там уже є реєстрація, тож окремий акаунт для цього не створюємо — API дозволяє 5 реєстрацій на годину).
import { test, expect } from './fixtures.js';
import { useTheme, expectNoA11yViolations } from './axe.js';

const PAGES = [
  ['головна', 'index.html'],
  ['каталог маршрутів', 'routes.html'],
  ['маршрут Говерла', 'route-hoverla.html'],
  ['озеро Несамовите', 'place-nesamovyte.html'],
  ['регіони', 'regions.html'],
  ['поради', 'tips.html'],
  ['про нас', 'about.html'],
  ['конструктор', 'planner.html'],
  ['приватність', 'privacy.html'],
  ['акаунт (гість)', 'account.html'],
  ['адмінка (до входу)', 'admin.html'],
  ['сторінка 404', 'no-such-page.html'],
];

for (const theme of ['light', 'dark']) {
  test.describe(`тема ${theme === 'dark' ? 'нічна' : 'денна'}`, () => {
    test.beforeEach(async ({ page }) => {
      await useTheme(page, theme);
    });

    for (const [name, path] of PAGES) {
      test(`${name}`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator('h1').first()).toBeVisible();
        await expectNoA11yViolations(page, `${path} (${theme})`);
      });
    }

    test('адмінка після демо-входу, усі вкладки', async ({ page }) => {
      await page.goto('admin.html');
      await page.getByRole('button', { name: 'Демо-вхід' }).click();
      await expect(page.getByText('Демо-режим: лише перегляд')).toBeVisible();
      for (const tab of ['Заявки на похід', 'Повідомлення', 'Відгуки', 'Користувачі']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
        await expectNoA11yViolations(page, `admin.html: вкладка «${tab}» (${theme})`);
      }
    });

    test('мобільне меню відкрите', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('index.html');
      await page.getByRole('button', { name: 'Відкрити меню' }).click();
      await expect(page.locator('#mobile-menu')).toBeVisible();
      await expectNoA11yViolations(page, `мобільне меню (${theme})`);
    });

    test('конструктор: готовий план', async ({ page }) => {
      await page.goto('planner.html');
      await page.locator('#p-region').selectOption('chornohora');
      await page.locator('#planner-form [type="submit"]').click();
      await expect(page.locator('#planner-result')).toContainText('День за годинами');
      await expectNoA11yViolations(page, `конструктор: результат (${theme})`);
    });
  });
}
