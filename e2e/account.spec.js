// Повний шлях акаунта одним користувачем (API дозволяє 5 реєстрацій на годину з адреси):
// реєстрація → похід з назвою з конструктора → «Мої походи» (перейменування) → зміна імені й пароля → вихід і вхід → видалення акаунта.
// Наприкінці акаунт видаляється, тож у базі після тестів нічого не лишається.
import { test, expect } from './fixtures.js';
import { expectNoA11yViolations } from './axe.js';

test.describe.configure({ mode: 'serial' });

const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const user = { name: 'Тест Наскрізний', email: `e2e-${id}@example.test`, password: `trail${id}1`, newPassword: `ridge${id}2` };

/** @type {import('@playwright/test').Page} */
let page;

test.beforeAll(async ({ browser }) => {
  // Окремий контекст, а не browser.newPage(): так вимагає axe для перевірки доступності
  page = await (await browser.newContext()).newPage();
});
test.afterAll(async () => {
  await page.context().close();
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
  await page.getByLabel('Назва походу (за бажанням)').fill('  Свидовець з друзями ');
  await page.getByRole('button', { name: 'Зберегти в акаунт' }).click();
  await expect(page.getByText('Збережено в акаунт.')).toBeVisible();

  await page.getByRole('link', { name: 'Мої походи' }).last().click();
  const trip = page.locator('#trips-list li').first();
  await expect(trip.locator('p').first()).toHaveText('Свидовець з друзями');
  await expect(trip).toContainText('Свидовець');
  await expect(trip).toContainText('4 дні');

  await trip.getByRole('link', { name: 'Відкрити в конструкторі' }).click();
  await expect(page.locator('#p-region')).toHaveValue('svydovets');
  await expect(page.locator('#p-days')).toHaveValue('4');
});

test('похід перейменовується просто в картці (Enter — зберегти, Escape — скасувати)', async () => {
  await page.goto('account.html');
  const trip = page.locator('#trips-list li').first();
  const rename = trip.getByRole('button', { name: 'Перейменувати' });

  // Escape скасовує й повертає фокус на кнопку
  await rename.click();
  const field = trip.getByLabel('Назва походу', { exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Свидовець з друзями');
  await field.fill('Не збережеться');
  await field.press('Escape');
  await expect(field).toBeHidden();
  await expect(rename).toBeFocused();
  await expect(trip.locator('p').first()).toHaveText('Свидовець з друзями');

  // Помилка — біля поля; Enter зберігає
  await rename.press('Enter');
  await field.fill('Рядок\tз табуляцією');
  await field.press('Enter');
  await expect(trip.locator('.field-error')).toHaveText('Назва містить недопустимі символи.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('Свидовець: Близниці');
  await field.press('Enter');

  const updated = page.locator('#trips-list li').first();
  await expect(updated.locator('p').first()).toHaveText('Свидовець: Близниці');
  await expect(updated).toContainText('Назву збережено.');
  await expect(updated.getByRole('button', { name: 'Перейменувати' })).toBeFocused();

  // Порожня назва прибирає її — заголовок знову складається з параметрів походу
  await updated.getByRole('button', { name: 'Перейменувати' }).click();
  await updated.getByLabel('Назва походу', { exact: true }).fill('   ');
  await updated.getByRole('button', { name: 'Зберегти', exact: true }).click();
  await expect(page.locator('#trips-list li').first().locator('p').first()).toHaveText(/^Свидовець · 4 дні/);

  await page.reload();
  await expect(page.locator('#trips-list li').first().locator('p').first()).toHaveText(/^Свидовець · 4 дні/);
});

// Доступність акаунта після входу (з походом у списку) — тут, бо окрема реєстрація лише для axe з'їла б ліміт API
test('акаунт після входу: без порушень доступності в денній і нічній темі', async () => {
  await page.goto('account.html');
  await expect(page.locator('#trips-list li').first()).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Нічна тема' });
  for (const theme of ['денна', 'нічна']) {
    if ((await toggle.getAttribute('aria-pressed')) !== String(theme === 'нічна')) await toggle.click();
    await expectNoA11yViolations(page, `account.html після входу (${theme})`);
  }
  await toggle.click(); // назад до денної — далі тести нічого не знають про тему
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
  // Ім'я лишається в прихованому блоці й після виходу — тож чекаємо, поки блок акаунта справді з'явиться
  await expect(page.locator('#account-user')).toBeVisible();
  await expect(page.locator('#account-name')).toHaveText('Тест Перейменований');
});

// Новий відгук надсилає сповіщення в Telegram, якщо його налаштовано в API. У CI Telegram немає,
// а локально тест пропускається, щоб кожен прогін не слав повідомлення модератору
// (увімкнути: API без TELEGRAM_* у змінних середовища і E2E_REVIEWS=1 для тестів).
test('відгук з акаунта: змінити на перевірці, потім видалити', async () => {
  test.skip(!process.env.CI && !process.env.E2E_REVIEWS, 'локально пропускаємо: новий відгук надіслав би сповіщення в Telegram');

  await page.goto('route.html?id=hoverla');
  const form = page.locator('#review-form');
  await form.locator('label[for="r-rating-5"]').click();
  await expect(form.getByLabel("Ім'я")).toHaveValue('Тест Перейменований'); // ім'я з акаунта підставляється саме
  await form.getByLabel('Відгук').fill('Перший варіант відгуку: гарна стежка й чудові краєвиди.');
  await form.getByRole('button', { name: 'Надіслати відгук' }).click();
  await expect(page.locator('#review-form-status')).toContainText('після перевірки');

  await page.goto('account.html#my-reviews');
  const review = page.locator('#reviews-list li').first();
  await expect(review).toContainText('На перевірці');
  await review.getByRole('button', { name: 'Змінити' }).click();
  await review.getByLabel('Оцінка', { exact: true }).selectOption('4');
  await review.getByLabel('Текст відгуку').fill('Другий варіант: стежка крута, але види варті кожного кроку.');
  await review.getByRole('button', { name: 'Зберегти зміни' }).click();

  const updated = page.locator('#reviews-list li').first();
  await expect(updated).toContainText('Другий варіант');
  await expect(updated.getByLabel('Оцінка: 4 з 5')).toBeVisible();

  await updated.getByRole('button', { name: 'Видалити' }).click();
  await updated.getByRole('button', { name: 'Точно видалити?' }).click();
  await expect(page.locator('#reviews-list')).toContainText('Відгуків з акаунта ще немає');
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
