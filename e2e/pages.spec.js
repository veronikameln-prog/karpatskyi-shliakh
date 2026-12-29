// Кожна сторінка відкривається, має заголовок і не сипле помилками; каталог і маршрут показують дані.
import { test, expect } from './fixtures.js';
import { expectNoA11yViolations } from './axe.js';

const PAGES = ['index.html', 'routes.html', 'regions.html', 'tips.html', 'about.html', 'planner.html', 'account.html', 'admin.html', 'privacy.html'];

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
  await expect(page).toHaveURL(/route-[a-z-]+\.html$/);
  await expect(page.locator('#route-title')).toContainText('Говерла');
  // Відгуки приходять з API: список заповнився (порожнього «Завантажуємо…» більше немає)
  await expect(page.locator('#reviews-list')).not.toContainText('Завантажуємо');
});

test('стара адреса route.html?id=… веде на сторінку маршруту, невідомий маршрут — «не знайдено»', async ({ page }) => {
  await page.goto('route.html?id=stii#reviews');
  await expect(page).toHaveURL(/\/route-stii\.html#reviews$/);
  await expect(page.locator('#route-title')).toHaveText('Гора Стій');
  await page.goto('route.html?id=nema');
  await expect(page.locator('#route-title')).toHaveText('Маршрут не знайдено');
});

test('аналітика вмикається лише після згоди, і її можна вимкнути', async ({ page }) => {
  // На localhost лічильника немає — підставляємо свій, щоб побачити, коли його запускають
  await page.addInitScript(() => { window.loaded = 0; window.loadAnalytics = () => { window.loaded += 1; }; });
  await page.goto('index.html');
  const banner = page.getByRole('region', { name: 'Згода на аналітику' });
  await expect(banner).toBeVisible();
  expect(await page.evaluate(() => window.loaded)).toBe(0);
  await expectNoA11yViolations(page, 'банер згоди');

  await banner.getByRole('button', { name: 'Не дозволяти' }).click();
  await expect(banner).toBeHidden();
  expect(await page.evaluate(() => window.loaded)).toBe(0);

  await page.goto('privacy.html');
  await expect(banner).toBeHidden();
  await expect(page.locator('#analytics-status')).toHaveText('Зараз аналітику вимкнено.');
  await page.getByRole('button', { name: 'Дозволити аналітику' }).click();
  await expect(page.locator('#analytics-status')).toHaveText('Зараз аналітику дозволено.');
  expect(await page.evaluate(() => window.loaded)).toBe(1);

  await page.evaluate(() => { document.cookie = '_ga=test; path=/'; });
  await page.getByRole('button', { name: 'Заборонити аналітику' }).click();
  await expect(page.locator('#analytics-status')).toHaveText('Зараз аналітику вимкнено.');
  expect(await page.evaluate(() => document.cookie)).not.toContain('_ga');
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

test('маршрут: шкала веде до зупинок, висотомір іде за стежкою, а до деталей можна перейти одразу', async ({ page }) => {
  await page.setViewportSize({ width: 1450, height: 800 });
  await page.goto('route-synevyr.html');
  const meter = page.locator('[data-ascent-height]');
  await expect(meter).toHaveText('836');
  await page.getByRole('navigation', { name: 'Зупинки маршруту' }).getByRole('button', { name: 'Озеро Синевир' }).click();
  await expect(page.getByRole('heading', { name: 'Озеро Синевир', exact: true })).toBeVisible();
  await expect(meter).toHaveText(/^(98|99|100)\d?$/);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(meter).toHaveText('836');
  await page.getByRole('link', { name: 'Одразу до деталей' }).click();
  await expect(page.locator('#route-stats')).toBeInViewport();
});

test('маршрут без руху: зупинки видно звичайним списком', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('route-pip-ivan.html');
  for (const name of ['Дземброня', 'Ліс', 'Полонина', 'Піп Іван']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
});

test('сервер не відповідає: каталог показує маршрути з файлу, не чекаючи тайм-ауту', async ({ page }) => {
  await page.route('**/api/**', () => {}); // запит «висить», як під час пробудження безкоштовного сервера
  await page.goto('/routes.html');
  await expect(page.locator('.route-tile').first()).toBeVisible({ timeout: 3500 });
});

test('друк маршруту: сцена не займає порожніх аркушів, усе видно, нічна тема стає світлою', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ks-theme', 'dark'));
  await page.goto('route-hoverla.html');
  await expect(page.locator('.ascent')).toHaveClass(/is-live/);
  const html = page.locator('html');

  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  await expect(html).not.toHaveClass(/dark/);
  expect(await page.locator('.ascent').evaluate((scene) => scene.offsetHeight)).toBeLessThan(1100);
  await expect(page.getByRole('heading', { name: 'Полонина', exact: true })).toBeVisible();
  expect(await page.locator('main [data-reveal]').evaluateAll((all) => all.filter((node) => getComputedStyle(node).opacity !== '1').length)).toBe(0);

  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(html).toHaveClass(/dark/);
});

test('меню: на низькому екрані гортається, Tab не виходить на сторінку, на широкому екрані відпускає прокрутку', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('tips.html');
  const toggle = page.locator('[data-menu-toggle]');
  const menu = page.locator('#mobile-menu');
  await toggle.click();
  expect(await menu.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(360);
  await menu.getByRole('link', { name: 'Про нас' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('link', { name: 'Про нас' })).toBeInViewport();
  await expect(page.locator('main')).toHaveJSProperty('inert', true);

  await page.setViewportSize({ width: 1366, height: 800 });
  await expect(page.locator('body')).not.toHaveClass(/overflow-hidden/);
  await expect(page.locator('main')).toHaveJSProperty('inert', false);
});

test('посилання #reviews веде до відгуків, порожня форма ставить фокус на оцінку', async ({ page }) => {
  await page.goto('route-hoverla.html#reviews');
  await expect(page.getByRole('heading', { name: 'Відгуки туристів' })).toBeInViewport();
  await page.locator('#review-form [type="submit"]').click();
  await expect(page.locator('#review-form [name="rating"]').first()).toBeFocused();
});

test('скрипти не завантажились: форми не кладуть пароль і контакти в адресу сторінки', async ({ page }) => {
  await page.route('**/src/js/**', (route) => route.abort());
  for (const [url, id] of [['account.html', 'login-form'], ['admin.html', 'login-form'], ['about.html', 'contact-form'], ['route-hoverla.html', 'review-form']]) {
    await page.goto(url);
    const before = page.url();
    await page.locator(`#${id}`).evaluate((form) => {
      form.querySelector('input:not([type="radio"], [type="checkbox"])').value = 'secret';
      form.requestSubmit();
    });
    await page.waitForTimeout(300);
    expect(page.url(), url).toBe(before);
    expect(await page.locator(`#${id} input:not([type="radio"], [type="checkbox"])`).first().inputValue()).toBe('secret');
  }
});

test('англійською сторінка маршруту перекладена: опис для пошуку й оцінки у формі', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ks-lang', 'en'));
  await page.goto('route-hoverla.html');
  await expect(page.locator('#route-description')).toContainText('past Mala Hoverla');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^The most popular way up/);
  await expect(page.getByTitle('5 out of 5')).toHaveCount(1);
});

test('«Як дістатися» веде до старту саме цього маршруту', async ({ page }) => {
  await page.goto('route-synevyr.html');
  await expect(page.locator('#route-access')).toContainText('Синевирської Поляни');
  await expect(page.locator('#route-access')).not.toContainText('Яремча');
  await expect(page.locator('#route-stats')).toContainText('Висота мети');
});

test('рельєф на телефоні: легенда маркування не під моделлю', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('route-syvulia.html');
  // Без відеокарти (сервер CI) сайт ховає рельєф: показуємо секцію самі й міряємо лише розкладку
  await expect(page.locator('#route-title')).toContainText('Сивуля');
  await page.evaluate(() => {
    document.querySelector('#relief').hidden = false;
    document.querySelector('[data-relief-trail]').innerHTML = '<p>Синє маркування: 3,9 км</p>'.repeat(5);
  });
  const [legend, stage, foot] = await Promise.all(['[data-relief-trail]', '[data-relief-stage]', '.relief-foot'].map((s) => page.locator(s).boundingBox()));
  expect(legend.y + legend.height).toBeLessThanOrEqual(stage.y);
  expect(stage.y + stage.height).toBeLessThanOrEqual(foot.y + 1);
});

test('«Як мине похід»: години на картках, триденний маршрут поділено на дні', async ({ page }) => {
  await page.goto('route-hoverla.html');
  await expect(page.locator('.day-stop time').first()).toHaveText('08:00');
  await expect(page.locator('.day-stop', { hasText: 'Говерла' })).toBeVisible();
  await page.goto('route-chornohora-traverse.html');
  await expect(page.getByRole('heading', { name: /^День \d$/ })).toHaveCount(3);
});

// Без відеокарти сайт показує картки замість 3D-карти: вдаємо, що її немає
const withoutWebGL = (page) => page.addInitScript(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
    return type.startsWith('webgl') ? null : original.call(this, type, ...rest);
  };
});

test('Регіони: без відеокарти хребет із карток виростає під час гортання', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await withoutWebGL(page);
  await page.goto('index.html');
  const regions = page.locator('#home-regions');
  await expect(regions).toHaveClass(/is-waiting/);
  await page.locator('#regions-title').evaluate((title) => title.scrollIntoView({ behavior: 'instant' }));
  await expect(regions).toHaveClass(/is-risen/);
  await regions.evaluate((list) => Promise.all(list.getAnimations({ subtree: true }).map((move) => move.finished)));
  await expect(regions.locator('.peak').first()).toHaveCSS('clip-path', 'none');
  await regions.getByRole('link', { name: 'Горгани' }).click();
  await expect(page).toHaveURL(/regions.*#gorgany/);
});

test('Регіони: якщо 3D-карта не завантажилася, лишаються картки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/assets/regions-map/map-all.bin', (route) => route.fulfill({ status: 404 }));
  await page.goto('index.html');
  if (await page.locator('#regions-map').isVisible()) await page.locator('#regions-map').evaluate((map) => map.scrollIntoView({ behavior: 'instant' }));
  await expect(page.locator('#regions-cards')).toBeVisible();
  await expect(page.locator('#regions-map')).toBeHidden();
});

test('Регіони: 3D-карта веде до масиву, показує фото гори, а озеро відкриває свою сторінку', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('index.html');
  const map = page.locator('#regions-map');
  test.skip(!(await map.isVisible()), 'тут немає відеокарти, карту замінюють картки');
  await map.evaluate((section) => section.scrollIntoView({ behavior: 'instant' }));
  // Одразу, поки детальна земля ще вантажиться: сусідній масив не має перехопити політ
  await map.getByRole('button', { name: 'Боржава' }).first().click();
  await expect.poll(() => map.evaluate((section) => section.regionsMap?.busy)).toBe(false);
  await expect(map.getByRole('heading', { name: 'Боржава' })).toBeVisible();
  await map.locator('.map-rail').getByRole('button', { name: 'Чорногора' }).click();
  await expect(map.getByRole('heading', { name: 'Чорногора' })).toBeVisible();
  await expect.poll(() => map.evaluate((section) => section.regionsMap.busy)).toBe(false);
  await map.getByRole('link', { name: 'Говерла' }).focus();
  await expect(map.locator('.card-spot')).toContainText('Говерла · 2061 м');
  await expectNoA11yViolations(page, 'карта регіонів');
  // Клік по озеру відкриває його сторінку з підйомом
  await map.getByRole('link', { name: 'озеро Несамовите' }).press('Enter');
  await expect(page).toHaveURL(/place-nesamovyte/);
  await expect(page.locator('h1')).toHaveText('Озеро Несамовите');
  await expect(page.locator('[data-ascent-height]')).toBeVisible();
});

test('каталог: сортування діє одразу, а «Назад» повертає ті самі картки', async ({ page }) => {
  await page.goto('routes.html');
  const cards = page.locator('#routes-grid > li');
  await expect(cards).toHaveCount(9);
  await page.locator('#f-sort').selectOption('peak');
  await expect(page).toHaveURL(/sort=peak/);
  await expect(cards.first()).toContainText('Говерла');

  await page.getByRole('button', { name: 'Показати ще' }).click();
  await expect(cards).not.toHaveCount(9);
  const total = await cards.count();
  const last = cards.last().getByRole('link').first();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page).toHaveURL(/route-[a-z-]+\.html$/);
  await page.goBack();
  await expect(cards).toHaveCount(total);
  await expect(cards.last()).toBeInViewport();
});

test('маршрут: оновлення посеред підйому лишає на тому самому місці', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('route-hoverla.html');
  await expect(page.locator('#route-content')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 1600, behavior: 'instant' }));
  await page.reload();
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - 1600) < 5)).toBe(true);
  await page.waitForTimeout(800); // відгуки й карта догружаються — місце не має зрушити
  expect(await page.evaluate(() => Math.abs(window.scrollY - 1600))).toBeLessThan(5);
});
