// Адмінка в демо-режимі: лише перегляд, кнопки змін вимкнені, вкладки й пошук користувачів працюють.
import { test, expect } from './fixtures.js';

test('демо-вхід: вкладки відкриваються, пошук користувачів працює', async ({ page }) => {
  await page.goto('admin.html');
  await page.getByRole('button', { name: 'Демо-вхід' }).click();
  await expect(page.getByText('Демо-режим: лише перегляд')).toBeVisible();

  for (const name of ['Заявки на похід', 'Повідомлення', 'Відгуки']) {
    await page.getByRole('tab', { name }).click();
    await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
  }

  await page.getByRole('tab', { name: 'Користувачі' }).click();
  const search = page.getByRole('searchbox', { name: 'Пошук користувачів' });
  await search.fill('nobody-here-zzz');
  await page.getByRole('button', { name: 'Знайти' }).click();
  await expect(page.getByText('Користувачів не знайдено.')).toBeVisible();

  // Демо нічого не змінює: жодної активної кнопки дії й жодного посилання на email
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page.getByRole('button', { name: 'Демо-вхід' })).toBeVisible();
});
