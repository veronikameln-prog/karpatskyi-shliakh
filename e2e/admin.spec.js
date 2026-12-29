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

test('адмінка: «Показати ще» не губить записів після модерації, пізня відповідь не лягає в чужу вкладку', async ({ page }) => {
  let reviews = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: `Відгук${i + 1}`, rating: 5, route: 'hoverla', routeName: 'Говерла', text: 'Текст', status: 'pending', createdAt: '2026-12-20T10:00:00Z' }));
  let delay = 0;
  await page.addInitScript(() => sessionStorage.setItem('ks-admin-token', 'test'));
  await page.route('**/api/admin/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith('/summary')) return route.fulfill({ headers, json: { role: 'admin', pendingReviews: reviews.length, newRequests: 0, newMessages: 0, users: 0 } });
    if (request.method() === 'PATCH') {
      reviews = reviews.filter((review) => !url.pathname.endsWith(`/${review.id}`));
      return route.fulfill({ headers, json: {} });
    }
    const all = url.pathname.endsWith('/reviews') ? reviews : [];
    const start = (Number(url.searchParams.get('page')) - 1) * 20;
    if (all.length && delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return route.fulfill({ headers, json: { items: all.slice(start, start + 20), total: all.length, totalPages: Math.ceil(all.length / 20), counts: {} } });
  });

  await page.goto('admin.html');
  const items = page.locator('#admin-list > li');
  await expect(items).toHaveCount(20);
  for (const left of [19, 18, 17]) {
    await items.first().getByRole('button', { name: 'Опублікувати' }).click();
    await expect(items).toHaveCount(left);
  }
  const more = page.getByRole('button', { name: 'Показати ще' });
  await more.click();
  await expect(items).toHaveCount(20);
  await more.click();
  await expect(items).toHaveCount(27);
  await expect(more).toBeHidden();
  expect(new Set(await items.allTextContents()).size).toBe(27);

  delay = 700;
  await page.getByRole('tab', { name: 'Відгуки' }).click();
  await page.getByRole('tab', { name: 'Повідомлення' }).click();
  await expect(page.getByText('Повідомлень тут немає.')).toBeVisible();
  await page.waitForTimeout(1000); // запізніла відповідь «Відгуків» уже прийшла
  await expect(items).toHaveCount(0);
});

test('адмінка: автор змінив відгук під час перевірки — з’являється нова версія й пояснення', async ({ page }) => {
  const review = { id: 1, name: 'Олена', rating: 5, route: 'hoverla', routeName: 'Говерла', text: 'Перша версія', status: 'pending', createdAt: '2026-12-20T10:00:00Z' };
  let sent;
  await page.addInitScript(() => sessionStorage.setItem('ks-admin-token', 'test'));
  await page.route('**/api/admin/**', async (route) => {
    const request = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.url().endsWith('/summary')) return route.fulfill({ headers, json: { role: 'admin', pendingReviews: 1, newRequests: 0, newMessages: 0, users: 0 } });
    if (request.method() === 'PATCH') {
      sent = request.postDataJSON();
      review.text = 'Друга версія';
      return route.fulfill({ status: 409, headers, json: { error: { code: 'REVIEW_CHANGED', message: 'Автор щойно змінив цей відгук. Прочитай нову версію.' } } });
    }
    return route.fulfill({ headers, json: { items: [review], total: 1, totalPages: 1, counts: { pending: 1 } } });
  });

  await page.goto('admin.html');
  await page.getByRole('button', { name: 'Опублікувати' }).click();
  await expect(page.locator('#admin-list')).toContainText('Друга версія');
  await expect(page.locator('#admin-status')).toHaveText('Автор щойно змінив цей відгук. Прочитай нову версію.');
  expect(sent).toEqual({ status: 'published', seen: { rating: 5, text: 'Перша версія' } });
});
