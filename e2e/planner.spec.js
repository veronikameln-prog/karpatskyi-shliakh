// Конструктор: план походу, оновлення при зміні параметрів, вибір маршруту, посилання на план.
import { test, expect } from './fixtures.js';

const plan = (page) => page.locator('#planner-result');

test('складає план і оновлює його при зміні кількості людей', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-region').selectOption('chornohora');
  await page.locator('#planner-form [type="submit"]').click();
  for (const title of ['День за годинами', 'Вода і їжа', 'Що взяти', 'Як дістатися']) {
    await expect(plan(page).getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(plan(page)).toContainText('08:00');
  await expect(plan(page)).toContainText('3 л');

  await page.getByRole('button', { name: 'Більше людей' }).click();
  await expect(plan(page)).toContainText('4,5 л');
});

test('неправильні дні — помилка біля поля, результату немає', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-days').fill('99');
  await page.locator('#planner-form [type="submit"]').click();
  await expect(page.locator('#p-days-error')).not.toBeEmpty();
  await expect(page.locator('#p-days')).toHaveAttribute('aria-invalid', 'true');
});

test('обраний маршрут лишається в посиланні на план', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('planner.html');
  await page.locator('#p-region').selectOption('borzhava');
  await page.locator('input[name="difficulty"][value="medium"]').check({ force: true });
  await page.locator('#planner-form [type="submit"]').click();
  const other = plan(page).locator('button[aria-pressed="false"]').first();
  const name = await other.textContent();
  await other.click();
  await expect(plan(page).locator('button[aria-pressed="true"]')).toHaveText(name);
  await expect(plan(page).locator('button[aria-pressed="true"]')).toBeFocused();

  await page.getByRole('button', { name: 'Скопіювати посилання на план' }).click();
  await expect(page.getByText('Посилання скопійовано')).toBeVisible();
  await page.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await expect(page.locator('#p-region')).toHaveValue('borzhava');
  await expect(plan(page).locator('button[aria-pressed="true"]')).toHaveText(name);
});

test('старе коротке посилання ?plan= відкривається з тими самими параметрами', async ({ page }) => {
  await page.route('**/api/plans/AbC123xy', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*' },
    json: { id: 'AbC123xy', input: { region: 'gorgany', days: 3, people: 2, difficulty: 'medium', stay: 'tent', extras: ['guide'] } },
  }));
  await page.goto('planner.html?plan=AbC123xy');
  await expect(page.locator('#p-region')).toHaveValue('gorgany');
  await expect(page.locator('#p-days')).toHaveValue('3');
  await expect(plan(page)).toContainText('День за годинами');
});

test('план переживає оновлення сторінки, хибне поле прибирає старий план, «Скинути» — остаточне', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-days').fill('4');
  await page.locator('#planner-form [type="submit"]').click();
  await expect(page).toHaveURL(/days=4/);
  await page.reload();
  await expect(plan(page)).toContainText('День за годинами');
  await expect(page.locator('#p-days')).toHaveValue('4');

  await page.locator('#p-days').fill('99');
  await page.locator('#p-days').blur();
  await expect(page.locator('#p-days-error')).not.toBeEmpty();
  await expect(plan(page)).not.toContainText('День за годинами');

  await page.locator('#planner-form [type="reset"]').click();
  await expect(page).not.toHaveURL(/\?/);
});
