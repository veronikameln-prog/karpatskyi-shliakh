// Адмінка: вхід (пароль або демо), модерація відгуків, заявки на похід, повідомлення з форми й акаунти користувачів.
// Токен зберігається в sessionStorage — зникає, щойно закрити вкладку. Усе, що ввели люди,
// виводиться лише через textContent (el), тож HTML із відгуку чи повідомлення не виконається.
import { api } from './api.js';
import { el, routeUrl } from './data.js';

const TOKEN_KEY = 'ks-admin-token';
const $ = (id) => document.getElementById(id);
const DATE = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const UAH = new Intl.NumberFormat('uk-UA');

const REVIEW_STATUS = { pending: 'На перевірці', published: 'Опубліковано', rejected: 'Відхилено' };
const REQUEST_STATUS = { new: 'Нові', in_progress: 'В роботі', done: 'Готово', cancelled: 'Скасовано' };
const TABS = {
  reviews: { path: '/admin/reviews', statuses: REVIEW_STATUS, initial: 'pending', empty: 'Відгуків тут немає.' },
  requests: { path: '/admin/requests', statuses: REQUEST_STATUS, initial: 'new', empty: 'Заявок тут немає.' },
  messages: { path: '/admin/messages', statuses: REQUEST_STATUS, initial: 'new', empty: 'Повідомлень тут немає.' },
  // Користувачів не модеруємо — замість фільтра статусів пошук за ім'ям чи email
  users: { path: '/admin/users', statuses: null, initial: null, empty: 'Користувачів не знайдено.' },
};
const DIFFICULTY = { easy: 'легкий', medium: 'середній', hard: 'складний' };
const STAY = { tent: 'намет', hut: 'колиба', hotel: 'готель' };
const PAGE_SIZE = 20;
const EXTRAS = { guide: 'гід', rent: 'прокат', transfer: 'трансфер' };

let token = null;
let role = null;
let tab = 'reviews';
let status = TABS.reviews.initial;
let loadId = 0; // номер останнього запиту списку: відповідь на попередній ігноруємо
let query = ''; // пошук у вкладці «Користувачі»

function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function saveToken(value) {
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Без сховища токен живе лише до перезавантаження сторінки
  }
}

const call = (path, options = {}) => api(path, { ...options, token });

/** Сесія закінчилась або токен недійсний — назад до входу */
function handleError(error) {
  if (error.status === 401) {
    logout(error.message);
    return;
  }
  // Поки панель закрита, її рядок стану не видно — пишемо біля форми входу
  $($('admin-panel').hidden ? 'login-error' : 'admin-status').textContent = error.message;
}

// ---------- Вхід і вихід ----------

async function login(path, body) {
  $('login-error').textContent = '';
  try {
    const result = await api(path, { method: 'POST', body });
    token = result.token;
    saveToken(token);
    await openPanel();
  } catch (error) {
    $('login-error').textContent = error.fields?.password || error.message;
  }
}

function logout(message = '') {
  token = null;
  role = null;
  saveToken(null);
  $('admin-panel').hidden = true;
  $('admin-login').hidden = false;
  $('login-error').textContent = message;
}

async function openPanel() {
  const summary = await call('/admin/summary');
  role = summary.role;
  $('admin-login').hidden = true;
  $('admin-panel').hidden = false;
  $('admin-role').textContent = role === 'demo' ? 'Демо-режим: лише перегляд, контакти приховано' : 'Адміністратор';
  updateBadges(summary);
  selectTab(tab);
}

function updateBadges({ pendingReviews, newRequests, newMessages, users }) {
  const set = (name, count) => {
    document.querySelector(`[data-badge="${name}"]`).textContent = count ? `(${count})` : '';
  };
  set('reviews', pendingReviews);
  set('requests', newRequests);
  set('messages', newMessages);
  set('users', users);
}

const refreshBadges = () => call('/admin/summary').then(updateBadges).catch(() => {});

// ---------- Вкладки й фільтр ----------

function selectTab(name) {
  tab = name;
  status = TABS[name].initial;
  document.querySelectorAll('[data-tab]').forEach((button) => {
    const active = button.dataset.tab === name;
    button.setAttribute('aria-selected', String(active));
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  renderFilter();
  load(true);
}

function renderFilter(counts = {}) {
  const box = $('status-filter');
  if (!TABS[tab].statuses) {
    if (!box.querySelector('[data-user-search]')) box.replaceChildren(userSearch());
    return;
  }
  box.replaceChildren(
    ...Object.entries(TABS[tab].statuses).map(([key, label]) => {
      const button = el('button', key === status ? 'btn-primary btn-sm' : 'btn-ghost btn-sm', counts[key] === undefined ? label : `${label} · ${counts[key]}`);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(key === status));
      button.addEventListener('click', () => {
        status = key;
        renderFilter(counts);
        load(true);
      });
      return button;
    }),
  );
}

// ---------- Список ----------

async function load(reset = false) {
  const id = ++loadId;
  const list = $('admin-list');
  // Оброблені записи зникають зі списку й зсувають сторінки, тож рахуємо від того, що є на екрані
  const shown = reset ? 0 : list.children.length;
  const page = Math.floor(shown / PAGE_SIZE) + 1;
  const more = $('admin-more');
  more.disabled = true;
  $('admin-status').textContent = reset ? 'Завантажуємо…' : '';
  try {
    const filter = TABS[tab].statuses ? `status=${status}&` : query ? `q=${encodeURIComponent(query)}&` : '';
    const result = await call(`${TABS[tab].path}?${filter}page=${page}&pageSize=${PAGE_SIZE}`);
    if (id !== loadId) return;
    const render = { reviews: reviewItem, requests: requestItem, messages: messageItem, users: userItem }[tab];
    if (reset) list.replaceChildren();
    list.append(...result.items.slice(shown % PAGE_SIZE).map(render));
    renderFilter(result.counts);
    $('admin-status').textContent = result.total ? '' : TABS[tab].empty;
    more.hidden = page >= result.totalPages;
  } catch (error) {
    if (id !== loadId) return;
    if (reset) {
      list.replaceChildren(); // не лишаємо під новою вкладкою записи попередньої
      more.hidden = true;
    }
    handleError(error);
  } finally {
    if (id === loadId) more.disabled = false;
  }
}

function itemShell(title, meta) {
  const li = el('li', 'card p-5 [overflow-wrap:anywhere]');
  const head = el('div', 'flex flex-wrap items-baseline justify-between gap-2');
  head.append(el('p', 'font-semibold text-heading', title), el('p', 'text-xs text-muted', meta));
  li.append(head);
  return li;
}

function actionButton(label, className, onClick) {
  const button = el('button', `${className} btn-sm`, label);
  button.type = 'button';
  button.disabled = role === 'demo';
  if (role === 'demo') button.title = 'У демо-режимі зміни вимкнено';
  button.addEventListener('click', onClick);
  return button;
}

/** Після зміни статусу запис зникає з поточного фільтра */
async function change(path, body, li, method = 'PATCH') {
  li.querySelectorAll('button, select').forEach((control) => (control.disabled = true));
  try {
    await call(path, { method, body });
    li.remove();
    refreshBadges();
    if (!$('admin-list').children.length) load(true);
    return true;
  } catch (error) {
    li.querySelectorAll('button, select').forEach((control) => (control.disabled = false));
    // Автор змінив відгук, поки його читали, — показуємо нову версію, а вже тоді пояснення
    if (error.code === 'REVIEW_CHANGED') await load(true);
    handleError(error);
    return false;
  }
}

function reviewItem(review) {
  const li = itemShell(`${review.name} · ${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}`, DATE.format(new Date(review.createdAt)));
  const route = el('a', 'text-sm text-accent underline', review.routeName);
  route.href = routeUrl({ id: review.route });
  if (review.fromAccount) li.querySelector('p').append(el('span', 'ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted', 'з акаунта'));
  li.append(route, el('p', 'mt-3 whitespace-pre-line', review.text));

  const actions = el('div', 'mt-4 flex flex-wrap gap-2');
  const path = `/admin/reviews/${review.id}`;
  const seen = { rating: review.rating, text: review.text };
  if (review.status !== 'published') actions.append(actionButton('Опублікувати', 'btn-primary', () => change(path, { status: 'published', seen }, li)));
  if (review.status !== 'rejected') actions.append(actionButton('Відхилити', 'btn-ghost', () => change(path, { status: 'rejected', seen }, li)));
  actions.append(
    actionButton('Видалити', 'btn-ghost', () => {
      if (confirm('Видалити відгук назавжди?')) change(path, undefined, li, 'DELETE');
    }),
  );
  li.append(actions);
  return li;
}

function contacts(item) {
  const box = el('p', 'mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm');
  const email = el('a', 'text-accent underline', item.email);
  if (role !== 'demo') email.href = `mailto:${item.email}`;
  box.append(email);
  if (item.phone) {
    const phone = el('a', 'text-accent underline', item.phone);
    if (role !== 'demo') phone.href = `tel:${item.phone}`;
    box.append(phone);
  }
  return box;
}

function statusSelect(item, path, li) {
  const label = el('label', 'mt-4 flex items-center gap-3 text-sm', 'Статус');
  const select = el('select', 'field w-auto py-2');
  for (const [key, text] of Object.entries(REQUEST_STATUS)) {
    const option = el('option', '', text);
    option.value = key;
    option.selected = key === item.status;
    select.append(option);
  }
  select.disabled = role === 'demo';
  select.addEventListener('change', async () => {
    if (!(await change(path, { status: select.value }, li))) select.value = item.status;
  });
  label.append(select);
  return label;
}

function requestItem(request) {
  const li = itemShell(`${request.name} · ${UAH.format(request.total)} грн`, DATE.format(new Date(request.createdAt)));
  const extras = request.extras.map((key) => EXTRAS[key]).join(', ');
  const trip = [
    request.region ?? 'будь-який регіон',
    `${request.days} дн., ${request.people} ос.`,
    DIFFICULTY[request.difficulty],
    STAY[request.stay],
    extras,
  ].filter(Boolean).join(' · ');
  if (request.fromAccount) li.querySelector('p').append(el('span', 'ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted', 'з акаунта'));
  li.append(contacts(request), el('p', 'mt-2 text-sm', trip));
  if (request.comment) li.append(el('p', 'mt-3 whitespace-pre-line', request.comment));
  li.append(statusSelect(request, `/admin/requests/${request.id}`, li));
  return li;
}

// ---------- Користувачі ----------

function userSearch() {
  const form = el('form', 'flex w-full max-w-md gap-2');
  form.dataset.userSearch = '';
  form.setAttribute('role', 'search');
  const input = el('input', 'field py-2');
  input.type = 'search';
  input.name = 'q';
  input.value = query;
  input.placeholder = "Ім'я або email";
  input.setAttribute('aria-label', 'Пошук користувачів');
  const button = el('button', 'btn-ghost btn-sm shrink-0', 'Знайти');
  form.append(input, button);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    query = input.value.trim();
    load(true);
  });
  return form;
}

function userItem(user) {
  const li = itemShell(user.name, DATE.format(new Date(user.createdAt)));
  li.dataset.userId = String(user.id);
  if (user.blocked) {
    li.querySelector('p').append(el('span', 'ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-400/20 dark:text-red-200', 'Заблоковано'));
  }
  // У демо-режимі email знеособлено — посилання на лист не потрібне
  const email = role === 'demo' ? el('p', 'text-sm text-muted', user.email) : el('a', 'text-sm text-accent underline', user.email);
  if (role !== 'demo') email.href = `mailto:${user.email}`;
  email.setAttribute('translate', 'no');
  const stats = el('p', 'mt-2 text-sm text-muted', `Походів: ${user.trips} · Відгуків: ${user.reviews} · Заявок: ${user.requests}`);

  const path = `/admin/users/${user.id}`;
  const actions = el('div', 'mt-4 flex flex-wrap gap-2');
  const setBusy = (busy) => actions.querySelectorAll('button').forEach((button) => (button.disabled = busy));

  // Блокування: картку перемальовуємо з відповіді сервера (позначка й підпис кнопки міняються)
  const toggle = actionButton(user.blocked ? 'Розблокувати' : 'Заблокувати', user.blocked ? 'btn-primary' : 'btn-ghost', async () => {
    setBusy(true);
    try {
      li.replaceWith(userItem(await call(path, { method: 'PATCH', body: { blocked: !user.blocked } })));
    } catch (error) {
      setBusy(false);
      handleError(error);
    }
  });

  // Видалення у два натискання без системного діалогу: перше питає, друге — видаляє
  let armed = false;
  let disarm;
  const remove = actionButton('Видалити', 'btn-ghost', async () => {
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
    armed = false;
    remove.textContent = 'Видалити';
    await change(path, undefined, li, 'DELETE');
  });

  actions.append(toggle, remove);
  li.append(email, stats, actions);
  return li;
}

function messageItem(message) {
  const li = itemShell(message.name, DATE.format(new Date(message.createdAt)));
  li.append(contacts(message), el('p', 'mt-3 whitespace-pre-line', message.message));
  li.append(statusSelect(message, `/admin/messages/${message.id}`, li));
  return li;
}

// ---------- Події ----------

$('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const password = $('a-password').value;
  if (!password) {
    $('login-error').textContent = 'Введи пароль.';
    return;
  }
  login('/admin/login', { password }).then(() => ($('a-password').value = ''));
});
$('demo-login').addEventListener('click', () => login('/admin/demo-login'));
$('logout').addEventListener('click', () => logout());
$('admin-more').addEventListener('click', () => load());
document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => selectTab(button.dataset.tab)));

// Повернулись у вкладку з дійсним токеном — одразу в робочу частину
token = readToken();
if (token) openPanel().catch(handleError);
