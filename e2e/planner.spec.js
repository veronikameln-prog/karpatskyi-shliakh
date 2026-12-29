// Конструктор: розрахунок, оновлення при зміні параметрів, посилання на план через API.
import { test, expect } from './fixtures.js';

const totalOf = async (page) => page.locator('#planner-result').getByText(/^Разом на групу:/).textContent();

test('рахує похід і перераховує при зміні кількості людей', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-region').selectOption('chornohora');
  await page.locator('#planner-form [type="submit"]').click();
  await expect(page.locator('#planner-result')).toContainText('орієнтовно з особи');
  const before = await totalOf(page);

  await page.getByRole('button', { name: 'Більше людей' }).click();
  await expect.poll(() => totalOf(page)).not.toBe(before);
});

test('неправильні дні — помилка біля поля, результату немає', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-days').fill('99');
  await page.locator('#planner-form [type="submit"]').click();
  await expect(page.locator('#p-days-error')).not.toBeEmpty();
  await expect(page.locator('#p-days')).toHaveAttribute('aria-invalid', 'true');
});

test('план за посиланням відкривається з тими самими параметрами', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-region').selectOption('gorgany');
  await page.locator('#p-days').fill('3');
  await page.locator('#planner-form [type="submit"]').click();
  await page.getByRole('button', { name: 'Зберегти план і отримати посилання' }).click();

  const link = page.getByRole('textbox', { name: 'Посилання на план' });
  await expect(link).toHaveValue(/plan=/);
  const url = await link.inputValue();

  await page.goto(url);
  await expect(page.locator('#p-region')).toHaveValue('gorgany');
  await expect(page.locator('#p-days')).toHaveValue('3');
  await expect(page.locator('#planner-result')).toContainText('орієнтовно з особи');
});

test('розрахунок переживає оновлення сторінки, хибне поле прибирає стару ціну, «Скинути» — остаточне', async ({ page }) => {
  await page.goto('planner.html');
  await page.locator('#p-days').fill('4');
  await page.locator('input[name="extras"][value="transfer"]').uncheck();
  await page.locator('#planner-form [type="submit"]').click();
  await expect(page).toHaveURL(/days=4/);
  await page.reload();
  await expect(page.locator('#planner-result')).toContainText('орієнтовно з особи');
  await expect(page.locator('#p-days')).toHaveValue('4');
  await expect(page.locator('input[name="extras"][value="transfer"]')).not.toBeChecked();

  await page.locator('#p-days').fill('99');
  await page.locator('#p-days').blur();
  await expect(page.locator('#p-days-error')).not.toBeEmpty();
  await expect(page.locator('#planner-result')).not.toContainText('орієнтовно з особи');

  await page.locator('#planner-form [type="reset"]').click();
  await expect(page).not.toHaveURL(/\?/);
});

test('заявка: виправлена після збою йде з новим ключем, незмінена — з тим самим', async ({ page }) => {
  const keys = [];
  await page.route('**/api/trips/requests', (route) => {
    if (route.request().method() === 'POST') keys.push(route.request().headers()['idempotency-key']);
    return route.abort();
  });
  await page.goto('planner.html?days=2&people=2');
  await page.getByRole('button', { name: 'Надіслати заявку' }).first().click();
  const form = page.locator('#request-form');
  await form.locator('[name="name"]').fill('Олена');
  await form.locator('[name="email"]').fill('a@example.test');
  await form.locator('[name="consent"]').check();
  const send = async (count) => {
    await form.locator('[type="submit"]').click();
    await expect.poll(() => keys.length).toBe(count);
    await expect(form.locator('[type="submit"]')).toBeEnabled();
  };
  await send(1);
  await send(2);
  await form.locator('[name="email"]').fill('b@example.test');
  await send(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});
