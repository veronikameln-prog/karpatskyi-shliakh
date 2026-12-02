// Адмінка в демо-режимі: лише перегляд, кнопки змін вимкнені, вкладки й пошук користувачів працюють.
// Справжні дії (блокування, видалення) тут не перевіряємо: у CI пароль адміна генерується випадково.
import { test, expect } from './fixtures.js';
import { API } from './global-setup.js';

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

test('демо-вхід: у картці користувача кнопки «Заблокувати» й «Видалити» є, але вимкнені', async ({ page, request }) => {
  // Окремий акаунт для перевірки; наприкінці видаляємо, щоб у базі нічого не лишалось
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const user = { name: 'Тест Адмінки', email: `e2e-admin-${id}@example.test`, password: `trail${id}1` };
  const registered = await request.post(`${API}/api/auth/register`, { data: user });
  expect(registered.ok(), await registered.text()).toBe(true);
  const { token } = await registered.json();

  try {
    await page.goto('admin.html');
    await page.getByRole('button', { name: 'Демо-вхід' }).click();
    await page.getByRole('tab', { name: 'Користувачі' }).click();
    await page.getByRole('searchbox', { name: 'Пошук користувачів' }).fill(user.email);
    await page.getByRole('button', { name: 'Знайти' }).click();

    const card = page.locator('#admin-list li');
    await expect(card).toHaveCount(1);
    for (const name of ['Заблокувати', 'Видалити']) {
      const button = card.getByRole('button', { name });
      await expect(button).toBeVisible();
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute('title', 'У демо-режимі зміни вимкнено');
    }
    await expect(card.getByText('Заблоковано')).toHaveCount(0);
  } finally {
    await request.delete(`${API}/api/me`, { data: { password: user.password }, headers: { Authorization: `Bearer ${token}` } });
  }
});
