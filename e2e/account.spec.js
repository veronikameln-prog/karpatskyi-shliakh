// Повний шлях акаунта одним користувачем (API дозволяє 5 реєстрацій на годину з адреси):
// реєстрація → похід з конструктора → «Мої походи» → зміна імені й пароля → вихід і вхід → видалення акаунта.
// Наприкінці акаунт видаляється, тож у базі після тестів нічого не лишається.
import { test, expect } from './fixtures.js';

test.describe.configure({ mode: 'serial' });

const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const user = { name: 'Тест Наскрізний', email: `e2e-${id}@example.test`, password: `trail${id}1`, newPassword: `ridge${id}2` };

/** @type {import('@playwright/test').Page} */
let page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});
test.afterAll(async () => {
  await page.close();
});

test('реєстрація', async () => {
  await page.goto('account.html#register');
  const form = page.locator('#register-form');
  await form.getByLabel("Ім'я").fill(user.name);
  await form.getByLabel('Email').fill(user.email);
  await form.getByLabel('Пароль').fill(user.password);
  await form.getByRole('button', { name: 'Створити акаунт' }).click();

  await expect(page.locator('#account-name')).toHaveText(user.name);
  await expect(page.locator('#trips-list')).toContainText('Тут з\'являться походи');
});

test('похід з конструктора зберігається в «Мої походи» і відкривається назад', async () => {
  await page.goto('planner.html');
  await page.locator('#p-region').selectOption('svydovets');
  await page.locator('#p-days').fill('4');
  await page.locator('#planner-form [type="submit"]').click();
  await page.getByRole('button', { name: 'Зберегти в акаунт' }).click();
  await expect(page.getByText('Збережено в акаунт.')).toBeVisible();

  await page.getByRole('link', { name: 'Мої походи' }).last().click();
  const trip = page.locator('#trips-list li').first();
  await expect(trip).toContainText('Свидовець');
  await expect(trip).toContainText('4 дні');

  await trip.getByRole('link', { name: 'Відкрити в конструкторі' }).click();
  await expect(page.locator('#p-region')).toHaveValue('svydovets');
  await expect(page.locator('#p-days')).toHaveValue('4');
});

test('похід видаляється у два натискання', async () => {
  await page.goto('account.html');
  const trip = page.locator('#trips-list li').first();
  await trip.getByRole('button', { name: 'Видалити' }).click();
  await trip.getByRole('button', { name: 'Точно видалити?' }).click();
  await expect(page.locator('#trips-list')).toContainText('Тут з\'являться походи');
});

test('зміна імені', async () => {
  const form = page.locator('#name-form');
  await form.getByLabel("Ім'я").fill('Тест Перейменований');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('#name-status')).toHaveText("Ім'я збережено.");
  await expect(page.locator('#account-name')).toHaveText('Тест Перейменований');
});

test('зміна пароля: неправильний поточний — помилка, правильний — пароль змінено', async () => {
  const form = page.locator('#password-form');
  await form.getByLabel('Поточний пароль').fill('wrong-pass1');
  await form.getByLabel('Новий пароль').fill(user.newPassword);
  await form.getByRole('button', { name: 'Змінити пароль' }).click();
  await expect(page.locator('#s-currentPassword-error')).toHaveText('Неправильний пароль.');

  await form.getByLabel('Поточний пароль').fill(user.password);
  await form.getByRole('button', { name: 'Змінити пароль' }).click();
  await expect(page.locator('#password-status')).toContainText('Пароль змінено.');
});

test('вихід і вхід з новим паролем; старий не підходить', async () => {
  await page.getByRole('button', { name: 'Вийти' }).click();
  const form = page.locator('#login-form');
  await expect(form).toBeVisible();

  await form.getByLabel('Email').fill(user.email);
  await form.getByLabel('Пароль').fill(user.password);
  await form.getByRole('button', { name: 'Увійти' }).click();
  await expect(page.locator('#login-status')).not.toBeEmpty();
  await expect(page.locator('#account-user')).toBeHidden();

  await form.getByLabel('Пароль').fill(user.newPassword);
  await form.getByRole('button', { name: 'Увійти' }).click();
  await expect(page.locator('#account-name')).toHaveText('Тест Перейменований');
});

test('видалення акаунта: після нього увійти вже не можна', async () => {
  await page.getByText('Видалити акаунт', { exact: true }).click();
  const form = page.locator('#delete-form');
  await form.getByLabel('Пароль для підтвердження').fill(user.newPassword);
  await form.getByRole('button', { name: 'Видалити акаунт назавжди' }).click();
  await expect(page.locator('#login-status')).toHaveText('Акаунт видалено. Дякуємо, що були з нами!');

  const login = page.locator('#login-form');
  await login.getByLabel('Email').fill(user.email);
  await login.getByLabel('Пароль').fill(user.newPassword);
  await login.getByRole('button', { name: 'Увійти' }).click();
  await expect(page.locator('#login-status')).not.toBeEmpty();
  await expect(page.locator('#account-user')).toBeHidden();
});
