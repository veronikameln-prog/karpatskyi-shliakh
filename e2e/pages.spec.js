// Кожна сторінка відкривається, має заголовок і не сипле помилками; каталог і маршрут показують дані.
import { test, expect } from './fixtures.js';

const PAGES = ['index.html', 'routes.html', 'regions.html', 'tips.html', 'about.html', 'planner.html', 'account.html', 'admin.html'];

for (const path of PAGES) {
  test(`${path} відкривається`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();
  });
}

test('каталог: пошук знаходить Говерлу, сторінка маршруту показує відгуки з API', async ({ page }) => {
  await page.goto('routes.html');
  await page.locator('#f-search').fill('Говерла');
  await expect(page.locator('#routes-status')).toContainText('Знайдено');
  const card = page.locator('#routes-grid a', { hasText: 'Говерла' }).first();
  await expect(card).toBeVisible();

  await card.click();
  await expect(page).toHaveURL(/route\.html\?id=/);
  await expect(page.locator('#route-title')).toContainText('Говерла');
  // Відгуки приходять з API: список заповнився (порожнього «Завантажуємо…» більше немає)
  await expect(page.locator('#reviews-list')).not.toContainText('Завантажуємо');
});

test('неіснуюча сторінка — 404', async ({ page }) => {
  const response = await page.goto('no-such-page.html');
  expect(response.status()).toBe(404);
});

test('головна: висотомір іде за прокруткою, переживає оновлення сторінки й зміну розміру', async ({ page }) => {
  await page.setViewportSize({ width: 1450, height: 680 });
  await page.goto('index.html');
  const meter = page.locator('[data-ascent-height]');
  await expect(meter).toHaveText('1263');

  await page.getByRole('button', { name: 'Вершина' }).click();
  await expect(meter).toHaveText('2061');
  await expect(page.getByRole('heading', { name: 'Вершина' })).toBeVisible();
  await page.reload();
  await expect(meter).toHaveText('2061');

  await page.setViewportSize({ width: 1208, height: 680 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(meter).toHaveText('1263');
  await expect(page.locator('h1')).toBeVisible();
});

test('головна без руху: усі чотири пояси видно звичайним списком', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('index.html');
  for (const name of ['Заросляк', 'Ліс', 'Полонина', 'Вершина']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
});
