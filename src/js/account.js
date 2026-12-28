// Сторінка «Мій акаунт»: вхід, реєстрація, профіль і вихід (налаштування — у account-settings.js).
// Ім'я та email перевіряються тими самими правилами, що й форма «Напиши нам» (validateField),
// пароль — тими самими, що на сервері. Помилки сервера показуються біля відповідних полів.
import { api } from './api.js';
import { validateField } from './form.js';
import { clearSession, getToken, getUser, saveSession, updateUser } from './session.js';
import { track } from './analytics.js';
import { fillSettings, initSettings } from './account-settings.js';
import { initPasswordReset } from './password-reset.js';
import { reviewActions } from './my-review-actions.js';
import { checkTripTitle, tripTitleField } from './trip-title.js';
import { LOCALE } from './i18n.js';
import { DIFFICULTY_LABELS, daysLabel, el, loadData, peopleLabel, routeUrl } from './data.js';
import { STAY_LABELS, formatUAH } from './planner-calc.js';

const $ = (id) => document.getElementById(id);
const DATE = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
const PASSWORD_MIN = 8;

function validatePassword(value, isNew) {
  if (!value) return isNew ? 'Придумай пароль.' : 'Введи пароль.';
  if (!isNew) return '';
  if (value.length < PASSWORD_MIN) return `Пароль — щонайменше ${PASSWORD_MIN} символів.`;
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Додай у пароль хоча б одну літеру й одну цифру.';
  return '';
}

function showError(prefix, name, message) {
  const input = $(`${prefix}-${name}`);
  $(`${prefix}-${name}-error`).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

// ---------- Вкладки «Вхід» / «Реєстрація» ----------

function selectTab(name) {
  const login = name === 'login';
  $('login-form').hidden = !login;
  $('register-form').hidden = login;
  for (const [id, active] of [['tab-login', login], ['tab-register', !login]]) {
    $(id).setAttribute('aria-selected', String(active));
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
}
$('tab-login').addEventListener('click', () => selectTab('login'));
$('tab-register').addEventListener('click', () => selectTab('register'));

// ---------- Показ профілю ----------

function showUser(user) {
  $('account-guest').hidden = true;
  $('account-user').hidden = false;
  $('account-name').textContent = user.name;
  $('account-email').textContent = user.email;
  $('account-since').hidden = !user.createdAt;
  if (user.createdAt) $('account-date').textContent = DATE.format(new Date(user.createdAt));
  fillSettings();
  loadTrips();
  loadReviews();
}

// ---------- «Мої походи» ----------

const EXTRA_LABELS = { guide: 'Гід', rent: 'Оренда спорядження', transfer: 'Трансфер до старту' };
let tripsLoaded = false;

/** Посилання, що відкриває похід у конструкторі з тими самими параметрами */
function plannerLink({ region, days, people, difficulty, stay, extras }) {
  const params = new URLSearchParams({ region, days: String(days), people: String(people), difficulty, stay });
  if (extras.length) params.set('extras', extras.join(','));
  return `planner.html?${params}`;
}

function tripItem(trip, regionNames) {
  const { input } = trip;
  const region = input.region === 'any' ? 'Будь-який регіон' : regionNames[input.region] || input.region;
  const item = el('li', 'rounded-2xl border border-line p-4');
  const heading = el('p', 'font-semibold text-heading', trip.title || [region, daysLabel(input.days), peopleLabel(input.people)].join(' · '));
  if (trip.title) heading.setAttribute('translate', 'no'); // назву дала людина — не перекладаємо
  item.append(heading);

  const details = [DIFFICULTY_LABELS[input.difficulty], STAY_LABELS[input.stay], ...input.extras.map((extra) => EXTRA_LABELS[extra])];
  if (trip.title) details.unshift(region, daysLabel(input.days), peopleLabel(input.people));
  item.append(el('p', 'mt-1 text-sm text-muted', details.join(' · ')));

  item.append(el('p', 'mt-2 text-sm font-medium tabular-nums text-heading', `Разом на групу: ${formatUAH(trip.total)} · ${formatUAH(trip.perPerson)} з особи`));

  const actions = el('div', 'mt-3 flex flex-wrap items-center gap-2');
  const open = el('a', 'btn-ghost btn-sm', 'Відкрити в конструкторі');
  open.href = plannerLink(input);
  const remove = el('button', 'btn-ghost btn-sm', 'Видалити');
  remove.type = 'button';
  const date = el('span', 'ml-auto text-xs text-muted', DATE.format(new Date(trip.createdAt)));
  date.setAttribute('translate', 'no');

  // Видалення у два кроки без системного діалогу: перше натискання питає, друге — видаляє
  let armed = false;
  let disarm;
  const problem = el('p', 'mt-2 text-sm text-red-700 dark:text-red-300');
  problem.setAttribute('role', 'alert');
  remove.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      remove.textContent = 'Точно видалити?';
      disarm = setTimeout(() => {
        armed = false;
        remove.textContent = 'Видалити';
      }, 4000);
      return;
    }
    clearTimeout(disarm);
    remove.disabled = true;
    try {
      await api(`/me/trips/${trip.id}`, { method: 'DELETE', token: getToken() });
      const list = item.parentElement;
      item.remove();
      if (!list.children.length) renderTrips([], regionNames);
    } catch (error) {
      if (error.status === 401) return signOut(error.message);
      remove.disabled = false;
      armed = false;
      remove.textContent = 'Видалити';
      problem.textContent = error.message;
      item.append(problem);
    }
  });

  const rename = el('button', 'btn-ghost btn-sm', 'Перейменувати');
  rename.type = 'button';
  rename.dataset.rename = '';
  rename.addEventListener('click', () => {
    const form = renameForm(trip, {
      onSaved: (updated) => {
        const fresh = tripItem(updated, regionNames);
        const saved = el('p', 'mt-2 text-sm text-muted', 'Назву збережено.');
        saved.setAttribute('role', 'status');
        fresh.append(saved);
        item.replaceWith(fresh);
        fresh.querySelector('[data-rename]').focus();
      },
      onCancel: () => {
        form.remove();
        actions.hidden = false;
        rename.focus();
      },
    });
    actions.hidden = true;
    item.append(form);
    form.querySelector('input').focus();
  });

  actions.append(open, rename, remove, date);
  item.append(actions);
  return item;
}

/** Перейменування просто в картці походу: Enter — зберегти, Escape — скасувати; порожня назва прибирає її */
function renameForm(trip, { onSaved, onCancel }) {
  const form = el('form', 'mt-3');
  form.noValidate = true;
  const title = tripTitleField({ label: 'Назва походу', value: trip.title ?? '', hint: 'Залиш поле порожнім, щоб прибрати назву.' });
  const buttons = el('div', 'flex flex-wrap gap-2');
  const save = el('button', 'btn-primary btn-sm', 'Зберегти');
  save.type = 'submit';
  const cancel = el('button', 'btn-ghost btn-sm', 'Скасувати');
  cancel.type = 'button';
  cancel.addEventListener('click', onCancel);
  buttons.append(save, cancel);
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onCancel();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    const problem = checkTripTitle(title.input.value);
    title.showError(problem);
    if (problem) return title.input.focus();
    save.disabled = true;
    save.textContent = 'Зберігаємо…';
    try {
      const updated = await api(`/me/trips/${trip.id}`, { method: 'PATCH', body: { title: title.input.value.trim() || null }, token: getToken() });
      onSaved(updated);
    } catch (error) {
      if (error.status === 401) return signOut(error.message);
      title.showError(error.fields?.title || error.message);
      title.input.focus();
      save.disabled = false;
      save.textContent = 'Зберегти';
    }
  });

  form.append(...title.nodes, buttons);
  return form;
}

function renderTrips(items, regionNames) {
  const box = $('trips-list');
  if (!items.length) {
    box.replaceChildren(el('p', '', 'Тут з\'являться походи, збережені з конструктора. Розрахуй похід і натисни «Зберегти в акаунт».'));
    return;
  }
  const list = el('ul', 'space-y-3');
  items.forEach((trip) => list.append(tripItem(trip, regionNames)));
  box.replaceChildren(list);
}

async function loadTrips() {
  if (tripsLoaded) return;
  tripsLoaded = true;
  const box = $('trips-list');
  box.replaceChildren(el('p', 'text-sm text-muted', 'Завантажуємо походи…'));
  try {
    const [{ items }, data] = await Promise.all([api('/me/trips', { token: getToken() }), loadData().catch(() => null)]);
    renderTrips(items, data?.regionNames ?? {});
    if (location.hash === '#trips') $('trips').scrollIntoView({ block: 'start' });
  } catch (error) {
    tripsLoaded = false;
    if (error.status === 401) return signOut(error.message);
    const retry = el('button', 'btn-ghost btn-sm mt-3', 'Спробувати ще раз');
    retry.type = 'button';
    retry.addEventListener('click', loadTrips);
    box.replaceChildren(el('p', 'text-sm', error.message), retry);
  }
}

// ---------- «Мої відгуки» (з усіма статусами модерації) ----------

const REVIEW_STATUS = {
  pending: { label: 'На перевірці', className: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-100' },
  published: { label: 'Опубліковано', className: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-100' },
  rejected: { label: 'Відхилено', className: 'bg-red-100 text-red-900 dark:bg-red-400/15 dark:text-red-100' },
};
let reviewsLoaded = false;

function myReviewItem(review) {
  const item = el('li', 'rounded-2xl border border-line p-4');
  const head = el('div', 'flex flex-wrap items-center justify-between gap-2');
  const route = el('a', 'font-semibold text-heading underline-offset-2 hover:underline', review.routeName);
  route.href = `${routeUrl({ id: review.route })}#reviews`;
  const status = REVIEW_STATUS[review.status] ?? REVIEW_STATUS.pending;
  head.append(route, el('span', `rounded-full px-2.5 py-0.5 text-xs font-medium ${status.className}`, status.label));

  const meta = el('p', 'mt-1 text-sm text-muted');
  const rating = el('span', 'text-amber-500', '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating));
  rating.setAttribute('role', 'img'); // зірочки — картинка з підписом, а не текст для читання
  rating.setAttribute('aria-label', `Оцінка: ${review.rating} з 5`);
  const date = el('span', '', ` · ${DATE.format(new Date(review.createdAt))}`);
  date.setAttribute('translate', 'no');
  meta.append(rating, date);

  // Текст — лише через textContent; переноси рядків зберігає whitespace-pre-line
  item.append(head, meta, el('p', 'mt-2 whitespace-pre-line text-sm', review.text));
  item.append(
    reviewActions(review, {
      // Змінений відгук знову на перевірці — перемальовуємо картку з новим статусом
      onSaved: (updated) => {
        const fresh = myReviewItem(updated);
        item.replaceWith(fresh);
        fresh.querySelector('a')?.focus();
      },
      onRemoved: () => {
        const list = item.parentElement;
        item.remove();
        if (!list.children.length) showNoReviews();
      },
      onUnauthorized: signOut,
    }),
  );
  return item;
}

function showNoReviews() {
  $('reviews-list').replaceChildren(el('p', '', 'Відгуків з акаунта ще немає. Відкрий маршрут, який уже пройдено, і поділися враженнями внизу сторінки.'));
}

async function loadReviews() {
  if (reviewsLoaded) return;
  reviewsLoaded = true;
  const box = $('reviews-list');
  box.replaceChildren(el('p', 'text-sm text-muted', 'Завантажуємо відгуки…'));
  try {
    const { items } = await api('/me/reviews', { token: getToken() });
    if (!items.length) return showNoReviews();
    const list = el('ul', 'space-y-3');
    items.forEach((review) => list.append(myReviewItem(review)));
    box.replaceChildren(list);
  } catch (error) {
    reviewsLoaded = false;
    if (error.status === 401) return signOut(error.message);
    const retry = el('button', 'btn-ghost btn-sm mt-3', 'Спробувати ще раз');
    retry.type = 'button';
    retry.addEventListener('click', loadReviews);
    box.replaceChildren(el('p', 'text-sm', error.message), retry);
  }
}

/** Вихід або недійсний вхід: повертаємо форму входу (з поясненням, якщо є) */
function signOut(message = '') {
  clearSession();
  tripsLoaded = false;
  reviewsLoaded = false;
  showGuest();
  selectTab('login');
  $('login-status').textContent = message;
}

function showGuest() {
  $('account-user').hidden = true;
  $('account-guest').hidden = false;
}

// ---------- Відправка форм ----------

/**
 * Спільна логіка обох форм: перевірка полів у браузері, запит, помилки сервера біля полів.
 * fields — [ім'я поля, функція перевірки]
 */
function handleForm(form, { prefix, fields, path, submitText, busyText, statusId, onSuccess }) {
  const submit = form.querySelector('[type="submit"]');
  const status = $(statusId);

  form.addEventListener('input', (event) => {
    const field = fields.find(([name]) => name === event.target.name);
    if (field && $(`${prefix}-${field[0]}-error`).textContent) showError(prefix, field[0], field[1](event.target.value));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    status.className = 'mt-3 text-center text-sm font-medium empty:hidden';
    const problems = fields.map(([name, check]) => {
      const message = check(form.elements[name].value);
      showError(prefix, name, message);
      return message;
    });
    if (problems.some(Boolean)) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    const body = Object.fromEntries(fields.map(([name]) => [name, name === 'password' ? form.elements[name].value : form.elements[name].value.trim()]));
    if (form.elements.website) body.website = form.elements.website.value;

    submit.disabled = true;
    submit.textContent = busyText;
    try {
      const session = await api(path, { method: 'POST', body });
      saveSession(session);
      form.reset();
      onSuccess(session.user);
    } catch (error) {
      if (error.fields) Object.entries(error.fields).forEach(([name, message]) => fields.some(([f]) => f === name) && showError(prefix, name, message));
      status.classList.add('text-red-700', 'dark:text-red-300');
      status.textContent = error.fields ? 'Перевір поля форми.' : error.message;
    } finally {
      submit.disabled = false;
      submit.textContent = submitText;
    }
  });
}

handleForm($('login-form'), {
  prefix: 'l',
  fields: [
    ['email', (value) => validateField('email', value)],
    ['password', (value) => validatePassword(value, false)],
  ],
  path: '/auth/login',
  submitText: 'Увійти',
  busyText: 'Входимо…',
  statusId: 'login-status',
  onSuccess: (user) => {
    track('login');
    showUser(user);
  },
});

handleForm($('register-form'), {
  prefix: 'r',
  fields: [
    ['name', (value) => validateField('name', value)],
    ['email', (value) => validateField('email', value)],
    ['password', (value) => validatePassword(value, true)],
  ],
  path: '/auth/register',
  submitText: 'Створити акаунт',
  busyText: 'Створюємо…',
  statusId: 'register-status',
  onSuccess: (user) => {
    track('sign_up');
    showUser(user);
  },
});

$('logout').addEventListener('click', () => signOut());

initSettings({
  onUserChange: (user) => {
    $('account-name').textContent = user.name;
  },
  onSignedOut: signOut,
});

const passwordReset = initPasswordReset({
  showGuest,
  showAuth: () => selectTab('login'),
  onSignedIn: (user) => {
    // Після нового пароля це може бути інший акаунт, ніж був на пристрої, — списки завантажуємо наново
    tripsLoaded = false;
    reviewsLoaded = false;
    track('login');
    showUser(user);
  },
});

// ---------- Старт: є збережений вхід? ----------

if (location.hash === '#register') selectTab('register');

// Посилання з листа (#reset=…) чи «Забули пароль?» (#forgot) — показуємо відповідну форму, навіть якщо вхід уже є
const token = passwordReset.route() ? null : getToken();
if (token) {
  // Одразу показуємо збережене ім'я, а сервер тим часом перевіряє, чи вхід ще дійсний
  const cached = getUser();
  if (cached) showUser(cached);
  api('/auth/me', { token })
    .then(({ user }) => {
      updateUser(user);
      showUser(user);
    })
    .catch((error) => {
      // Прострочений чи недійсний токен — просимо увійти; мережеві збої не викидають людину з акаунта
      if (error.status === 401) signOut(error.message);
    });
}
