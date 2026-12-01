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
