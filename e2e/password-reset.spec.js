// «Забули пароль?»: справжні листи в тестах не надсилаються, тож відповіді API на /auth/password-reset*
// підставляються (page.route) — перевіряємо саме поведінку сторінки: форми, повідомлення, вхід і чистку адреси.
import { test, expect } from './fixtures.js';

const SENT = 'Якщо акаунт з таким email є, ми надіслали лист із посиланням для нового пароля. Посилання діє 1 годину.';
const user = { id: 9001, name: 'Тест Відновлення', email: 'reset-e2e@example.test', createdAt: '2026-12-01T10:00:00.000Z' };

const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('посилання «Забули пароль?» → форма email → однакове повідомлення', async ({ page }) => {
  let sentBody = null;
  await page.route(`**/api/auth/password-reset`, (route) => {
    sentBody = route.request().postDataJSON();
    return json(route, 202, { message: SENT });
  });

  await page.goto('account.html');
  await page.locator('#l-email').fill('reset-e2e@example.test');
  await page.getByRole('link', { name: 'Забули пароль?' }).click();

  const form = page.locator('#forgot-form');
  await expect(form).toBeVisible();
  await expect(page.locator('#login-form')).toBeHidden();
  await expect(form.getByLabel('Email')).toHaveValue('reset-e2e@example.test');

  await form.getByLabel('Email').fill('не-email');
  await form.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('#f-email-error')).not.toBeEmpty();
  expect(sentBody).toBeNull();

  await form.getByLabel('Email').fill('reset-e2e@example.test');
  await form.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('#forgot-status')).toHaveText(SENT);
  expect(sentBody).toEqual({ email: 'reset-e2e@example.test' });

  await form.getByRole('link', { name: 'Повернутися до входу' }).click();
  await expect(page.locator('#login-form')).toBeVisible();
  await expect(page).toHaveURL(/account\.html$/);
});

test('посилання з листа: новий пароль → вхід, токен зникає з адреси', async ({ page }) => {
  let confirmBody = null;
  await page.route(`**/api/auth/password-reset/confirm`, (route) => {
    confirmBody = route.request().postDataJSON();
    return json(route, 200, { token: 'e2e-session-token', expiresAt: '2027-01-01T00:00:00.000Z', user });
  });
  await page.route(`**/api/me/trips`, (route) => json(route, 200, { items: [], limit: 50 }));
  await page.route(`**/api/me/reviews`, (route) => json(route, 200, { items: [] }));

  await page.goto('account.html#reset=Tok3n_from-email');
  const form = page.locator('#reset-form');
  await expect(form).toBeVisible();
  await expect(page.locator('#auth-panels')).toBeHidden();

  await form.getByLabel('Новий пароль').fill('abcdefgh');
  await form.getByRole('button', { name: 'Зберегти пароль і увійти' }).click();
  await expect(page.locator('#n-newPassword-error')).toHaveText('Додай у пароль хоча б одну літеру й одну цифру.');

  await form.getByLabel('Новий пароль').fill('hoverla2061');
  await form.getByRole('button', { name: 'Зберегти пароль і увійти' }).click();

  await expect(page.locator('#account-name')).toHaveText(user.name);
  expect(confirmBody).toEqual({ token: 'Tok3n_from-email', newPassword: 'hoverla2061' });
  await expect(page).toHaveURL(/account\.html$/);
  expect(await page.evaluate(() => localStorage.getItem('ks-user-token'))).toBe('e2e-session-token');
});

test('застаріле посилання: пояснення й кнопка нового листа', async ({ page }) => {
  const message = 'Посилання для відновлення пароля недійсне або застаріло. Попроси новий лист.';
  await page.route(`**/api/auth/password-reset/confirm`, (route) => json(route, 400, { error: { code: 'INVALID_RESET_TOKEN', message } }));

  await page.goto('account.html#reset=expired-token');
  const form = page.locator('#reset-form');
  await form.getByRole('textbox', { name: 'Новий пароль' }).fill('hoverla2061');
  await form.getByRole('button', { name: 'Зберегти пароль і увійти' }).click();
  await expect(page.locator('#reset-status')).toHaveText(message);

  await page.getByRole('link', { name: 'Надіслати новий лист' }).click();
  await expect(page.locator('#forgot-form')).toBeVisible();
  await expect(page).toHaveURL(/#forgot$/);
});
