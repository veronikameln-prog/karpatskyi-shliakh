// Інтерфейс конструктора походу: читає форму, показує помилки й результат.
// Уся логіка плану — у planner-calc.js (покрита автотестами).
import { validateTrip, buildPlan, matchRoutes, plannerUrl, LIMITS } from './planner-calc.js';
import { loadData, loadError, el, icon, routeUrl, setPhoto, DIFFICULTY_LABELS, daysLabel, peopleLabel } from './data.js';
import { track } from './analytics.js';
import { api, newIdempotencyKey } from './api.js';
import { clearSession, getToken } from './session.js';
import { checkTripTitle, tripTitleField } from './trip-title.js';

const form = document.getElementById('planner-form');
const result = document.getElementById('planner-result');
const emptyState = result.querySelector('[data-result-empty]');
const body = result.querySelector('[data-result-body]');
const status = document.getElementById('planner-status');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const NOTE_STYLES = {
  warning: 'border-red-300 bg-red-50 text-red-900 dark:border-red-400/40 dark:bg-red-400/10 dark:text-red-100',
  tip: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-100',
  info: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-400/40 dark:bg-sky-400/10 dark:text-sky-100',
};
const NOTE_TITLES = { warning: 'Увага', tip: 'Порада', info: 'До відома' };

let calculatedOnce = false; // уже натискали «Скласти план» (навіть з помилкою в полях)
let chosenRoute = new URLSearchParams(location.search).get('route'); // обраний серед варіантів; null — найкращий збіг
let latest = 0; // номер останнього запиту плану: повільна відповідь не замінить новішу

let schedules = null;
const loadSchedules = () => {
  schedules ??= fetch('data/day-plans.json').then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
  schedules.catch(() => {
    schedules = null; // наступна спроба зробить новий запит
  });
  return schedules;
};

// ---------- Читання форми ----------
function readForm() {
  const data = new FormData(form);
  return {
    region: data.get('region'),
    days: data.get('days'),
    people: data.get('people'),
    difficulty: data.get('difficulty'),
    stay: data.get('stay'),
  };
}

// ---------- Помилки полів ----------
function setFieldError(name, message) {
  const input = form.elements[name];
  const error = document.getElementById(`p-${name}-error`);
  if (!input || !error) return;
  error.textContent = message || '';
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

function showErrors(errors) {
  ['days', 'people'].forEach((name) => setFieldError(name, errors[name]));
}

// ---------- Кнопки −/+ ----------
form.querySelectorAll('[data-step]').forEach((button) => {
  button.addEventListener('click', () => {
    const name = button.dataset.step;
    const input = form.elements[name];
    const { min, max } = LIMITS[name];
    const current = Number.parseInt(input.value, 10);
    const base = Number.isNaN(current) ? min : current;
    input.value = String(Math.min(max, Math.max(min, base + Number(button.dataset.delta))));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

// ---------- Результат ----------
function renderEmpty() {
  latest += 1;
  status.textContent = '';
  body.replaceChildren();
  body.hidden = true;
  emptyState.hidden = false;
}

function renderInvalid() {
  latest += 1;
  status.textContent = '';
  emptyState.hidden = true;
  body.hidden = false;
  body.replaceChildren(
    el('p', `mt-4 rounded-xl border p-4 text-sm ${NOTE_STYLES.warning}`, 'Виправ поля, позначені червоним, – і план одразу з\'явиться.'),
  );
}

const section = (title, ...nodes) => {
  const box = el('section', 'mt-8');
  box.append(el('h3', 'font-sans text-lg font-bold text-heading', title), ...nodes);
  return box;
};

async function renderTrip(values) {
  const request = ++latest;
  emptyState.hidden = true;
  body.hidden = false;
  if (!body.childElementCount) body.replaceChildren(el('p', 'mt-4 text-sm text-muted', 'Складаємо план…'));
  try {
    const [data, days] = await Promise.all([loadData(), loadSchedules()]);
    if (request !== latest) return;
    const { routes, relaxed } = matchRoutes(data.routes, values);
    if (!routes.length) {
      body.replaceChildren(el('p', 'mt-4', 'Під ці параметри маршрутів поки немає. Спробуй додати днів або змінити складність.'));
      status.textContent = '';
      return;
    }
    const route = routes.find(({ id }) => id === chosenRoute) || routes[0];
    body.replaceChildren(...planNodes({ values, route, routes, relaxed, data, schedule: days[route.id] || [] }));
    status.textContent = `План готовий: ${route.name}`;
  } catch (error) {
    if (request !== latest) return;
    console.warn('Не вдалося скласти план:', error);
    body.replaceChildren(loadError(() => renderTrip(values)));
  }
}

function planNodes({ values, route, routes, relaxed, data, schedule }) {
  const plan = buildPlan(values, route);
  const region = data.regions.find(({ id }) => id === route.region);
  const nodes = [el('p', 'mt-1 text-sm text-muted', `${daysLabel(values.days)} · ${peopleLabel(values.people)}`)];
  if (relaxed === 'difficulty') {
    nodes.push(el('p', 'mt-3 text-sm text-muted', 'Маршрутів такої складності тут немає – ось найближчий за складністю.'));
  } else if (relaxed === 'region') {
    nodes.push(el('p', 'mt-3 text-sm text-muted', 'На твою кількість днів тут маршрутів немає – ось варіант в іншому регіоні.'));
  }

  nodes.push(routeHero(route, region));
  if (routes.length > 1) nodes.push(routeChoice(values, routes, route));

  if (plan.notes.length) {
    const list = el('ul', 'mt-5 space-y-3');
    list.setAttribute('aria-label', 'Попередження і поради');
    plan.notes.forEach((note) => {
      const item = el('li', `rounded-xl border p-3 text-sm ${NOTE_STYLES[note.type]}`);
      item.append(el('strong', 'font-semibold', `${NOTE_TITLES[note.type]}: `), document.createTextNode(note.text));
      list.append(item);
    });
    nodes.push(list);
  }

  nodes.push(
    section('День за годинами', ...schedule.flatMap((stops, i) => dayBlock(stops, schedule.length > 1 ? i + 1 : 0)),
      el('p', 'mt-3 text-xs text-muted', 'Години орієнтовні: спокійний крок із перепочинками. Май запас до темряви.')),
    section('Вода і їжа', suppliesBlock(plan)),
    section('Що взяти', ...packingBlock(plan.packing)),
    section('Як дістатися', accessBlock(route, region)),
    saveBlock(values, route),
  );
  return nodes;
}

function routeHero(route, region) {
  const card = el('a', 'plan-hero');
  card.href = routeUrl(route);
  const img = el('img');
  setPhoto(img, route.image, '(min-width: 64em) 44rem, 100vw');
  img.alt = '';
  const stats = [region.name, DIFFICULTY_LABELS[route.difficulty], daysLabel(route.days), `${route.distanceKm} км`, `набір ${route.gainM} м`];
  const more = el('span', 'mt-2 inline-flex items-center gap-1.5 text-sm font-semibold', 'Про маршрут');
  more.append(icon('arrow'));
  card.append(img, el('span', 'font-display text-2xl font-bold md:text-3xl', route.name), el('span', 'mt-1 text-sm', stats.join(' · ')), more);
  return card;
}

/** Інші маршрути під ті самі параметри: натискання перебудовує план. */
function routeChoice(values, routes, current) {
  const box = el('div', 'mt-4');
  const label = el('p', 'text-sm font-semibold text-heading', 'Також підходять');
  label.id = 'plan-choice-label';
  const list = el('div', 'mt-2 flex flex-wrap gap-2');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-labelledby', label.id);
  routes.forEach((route) => {
    const button = el('button', 'plan-choice', route.name);
    button.type = 'button';
    button.dataset.route = route.id;
    button.setAttribute('aria-pressed', String(route === current));
    button.addEventListener('click', async () => {
      chosenRoute = route.id;
      keepInUrl(values);
      await renderTrip(values);
      body.querySelector(`[data-route="${CSS.escape(route.id)}"]`)?.focus({ preventScroll: true });
    });
    list.append(button);
  });
  box.append(label, list);
  return box;
}

function dayBlock(stops, number) {
  const list = el('ol', 'plan-day');
  stops.forEach(({ time, title, altitude }) => {
    const item = el('li');
    const clock = el('time', '', time);
    clock.dateTime = time;
    item.append(clock, el('span', 'font-medium text-heading', title));
    if (altitude) item.append(el('span', 'ml-auto shrink-0 text-sm text-muted', `${altitude} м`));
    list.append(item);
  });
  return number ? [el('h4', 'mt-4 font-sans text-sm font-semibold text-accent', `День ${number}`), list] : [list];
}

const amount = (n) => String(n).replace('.', ',');

function suppliesBlock({ water, food }) {
  const list = el('dl', 'mt-3 grid grid-cols-2 gap-3');
  const add = (label, value, hint) => {
    const box = el('div', 'rounded-2xl bg-surface-2 p-4');
    box.append(el('dt', 'text-sm text-muted', label), el('dd', 'mt-1 font-display text-3xl font-bold text-heading', value), el('dd', 'mt-1 text-sm text-muted', hint));
    list.append(box);
  };
  const meals = [['Сніданки', food.breakfasts], ['Обіди', food.lunches], ['Вечері', food.dinners]].filter(([, count]) => count);
  add('Вода на старт', `${amount(water.group)} л`, `По ${amount(water.perPerson)} л кожному щодня`);
  add('Їжа на всіх', `${amount(food.kg)} кг`, meals.map(([name, count]) => `${name}: ${count}`).join(' · '));
  return list;
}

function packingBlock({ each, shared }) {
  const column = (title, items) => {
    const box = el('div');
    const list = el('ul', 'plan-pack');
    list.append(...items.map((text) => el('li', '', text)));
    box.append(el('h4', 'font-sans text-sm font-semibold text-accent', title), list);
    return box;
  };
  const columns = el('div', 'mt-3 grid gap-5 sm:grid-cols-2');
  columns.append(column('Кожному', each), column('На всю групу', shared));
  const link = el('a', 'mt-4 inline-block py-1 text-sm font-semibold text-accent underline-offset-4 hover:underline', 'Чек-лист спорядження →');
  link.href = 'tips.html#checklist-form';
  return [columns, link];
}

function accessBlock(route, region) {
  const list = el('ol', 'mt-3 list-decimal space-y-1.5 pl-5 text-sm');
  list.append(...(route.access || region.access || []).map((step) => el('li', '', step)));
  const box = el('div');
  box.append(list, el('p', 'mt-3 text-sm text-muted', `Найкращий сезон: ${region.season}`));
  return box;
}

// ---------- Поділитися: усі параметри вже в адресі, тож сервер не потрібен ----------
function saveBlock(values, route) {
  const box = el('div', 'mt-8 border-t border-line pt-5');
  const button = el('button', 'btn-primary btn-sm w-full', 'Скопіювати посилання на план');
  button.type = 'button';
  const message = el('p', 'mt-2 text-center text-sm empty:hidden');
  message.setAttribute('role', 'status');
  button.addEventListener('click', async () => {
    const link = new URL(plannerUrl(values, route.id), location.href).href;
    try {
      await navigator.clipboard.writeText(link);
      message.textContent = 'Посилання скопійовано – надішли його друзям.';
    } catch {
      // буфер обміну недоступний — показуємо посилання, щоб скопіювати вручну
      const field = el('input', 'field py-2 text-sm');
      field.readOnly = true;
      field.value = link;
      field.setAttribute('aria-label', 'Посилання на план');
      button.replaceWith(field);
      field.select();
    }
    track('planner_saved');
  });
  box.append(button, message, accountSaveBlock(values, route));
  return box;
}

// ---------- «Мої походи»: POST /api/me/trips (лише для тих, хто увійшов) ----------
let tripTitle = ''; // назва переживає вибір іншого маршруту: блок тоді малюється наново
function accountSaveBlock(values, route) {
  const wrap = el('div', 'mt-3');
  const loginHint = () => {
    const hint = el('p', 'text-center text-sm text-muted');
    const link = el('a', 'font-semibold text-accent underline-offset-2 hover:underline', 'Увійди');
    link.href = 'account.html';
    hint.append(link, document.createTextNode(', щоб зберігати походи в акаунт.'));
    return hint;
  };
  if (!getToken()) {
    wrap.append(loginHint());
    return wrap;
  }

  const title = tripTitleField({ label: 'Назва походу (за бажанням)', value: tripTitle });
  const button = el('button', 'btn-ghost btn-sm w-full', 'Зберегти в акаунт');
  button.type = 'button';
  const status = el('p', 'mt-2 text-center text-sm empty:hidden');
  status.setAttribute('role', 'status');
  let key = newIdempotencyKey(); // повторне натискання не збереже похід двічі
  title.input.addEventListener('input', () => {
    tripTitle = title.input.value;
    key = newIdempotencyKey(); // інша назва — це вже інше збереження
  });
  // Enter у полі назви зберігає похід (а не перераховує конструктор)
  title.input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!button.disabled) button.click();
  });
  button.addEventListener('click', async () => {
    const problem = checkTripTitle(title.input.value);
    title.showError(problem);
    if (problem) return title.input.focus();
    button.disabled = true;
    status.textContent = 'Зберігаємо…';
    try {
      const body = { ...values, route: route.id, title: title.input.value.trim() || undefined };
      await api('/me/trips', { method: 'POST', body, token: getToken(), idempotencyKey: key });
      const done = el('p', 'text-center text-sm text-muted', 'Збережено в акаунт. ');
      const link = el('a', 'font-semibold text-accent underline-offset-2 hover:underline', 'Мої походи');
      link.href = 'account.html#trips';
      done.append(link);
      wrap.replaceChildren(done);
      tripTitle = '';
      track('trip_saved');
    } catch (error) {
      if (error.status === 401) {
        clearSession();
        wrap.replaceChildren(el('p', 'text-center text-sm', error.message), loginHint());
        return;
      }
      if (error.fields?.title) {
        status.textContent = '';
        title.showError(error.fields.title);
        title.input.focus();
      } else {
        status.textContent = error.message;
      }
      button.disabled = false;
    }
  });
  const titleBox = el('div', 'mb-2 text-left');
  titleBox.append(...title.nodes);
  wrap.append(titleBox, button, status);
  return wrap;
}

/** Відкриття збереженого плану: planner.html?plan=AbC123xy */
async function loadSavedPlan(id) {
  emptyState.replaceChildren(el('p', '', 'Завантажуємо план…'));
  try {
    const data = await api(`/plans/${encodeURIComponent(id)}`);
    if (calculatedOnce) return false; // сервер прокидався довго, і людина вже склала свій план
    const { input } = data;
    form.elements.region.value = input.region;
    form.elements.days.value = String(input.days);
    form.elements.people.value = String(input.people);
    for (const name of ['difficulty', 'stay']) {
      const radio = form.querySelector(`input[name="${name}"][value="${CSS.escape(input[name])}"]`);
      if (radio) radio.checked = true;
    }
    return true;
  } catch (error) {
    if (calculatedOnce) return false;
    emptyState.hidden = false;
    emptyState.replaceChildren(el('p', '', error.status === 404 ? 'Такого збереженого плану немає. Склади новий – це хвилина.' : error.message));
    return false;
  }
}

// Параметри — в адресі: розрахунок переживає оновлення сторінки й зміну мови, а посилання веде саме на нього
const keepInUrl = (values) => history.replaceState(null, '', plannerUrl(values, chosenRoute));

// ---------- Події ----------
function calculate({ scroll } = { scroll: false }) {
  const { ok, errors, values } = validateTrip(readForm());
  showErrors(errors);
  calculatedOnce = true;

  if (!ok) {
    renderInvalid();
    return false;
  }
  renderTrip(values);
  if (scroll) keepInUrl(values);

  // На телефоні результат під формою — прокручуємо до нього
  if (scroll && window.matchMedia('(max-width: 63.99em)').matches) {
    result.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }
  return true;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!calculate({ scroll: true })) {
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  const { values } = validateTrip(readForm());
  track('planner_calculate', { days: values.days, people: values.people }); // скільки разів реально складають план
});

// Після першого розрахунку результат оновлюється одразу при зміні параметрів
let timer;
const onChange = (event) => {
  if (event.target.name in { days: 1, people: 1 }) setFieldError(event.target.name, '');
  if (!calculatedOnce) return;
  clearTimeout(timer);
  const { ok, errors, values } = validateTrip(readForm());
  if (ok) {
    timer = setTimeout(() => {
      renderTrip(values);
      keepInUrl(values);
    }, 250);
  } else if (event.type === 'change') {
    // Поле вже полишили з помилкою — не лишаємо поруч старий план
    showErrors(errors);
    renderInvalid();
  }
};
form.addEventListener('input', onChange);
form.addEventListener('change', onChange);

form.addEventListener('reset', () => {
  calculatedOnce = false;
  chosenRoute = null;
  tripTitle = '';
  clearTimeout(timer);
  showErrors({});
  renderEmpty();
  history.replaceState(null, '', location.pathname);
});

// Перехід зі сторінки маршруту: planner.html?region=chornohora&days=1&people=2&stay=hut&difficulty=medium
// Значення з адреси перевіряються так само, як і введені вручну.
function prefillFromUrl() {
  const params = new URLSearchParams(location.search);
  if (!params.size) return false;
  const region = params.get('region');
  if ([...form.elements.region.options].some((o) => o.value === region)) form.elements.region.value = region;
  if (params.has('days')) form.elements.days.value = params.get('days');
  if (params.has('people')) form.elements.people.value = params.get('people');
  ['difficulty', 'stay'].forEach((name) => {
    const input = form.querySelector(`input[name="${name}"][value="${CSS.escape(params.get(name) || '')}"]`);
    if (input) input.checked = true;
  });
  return true;
}
const planId = new URLSearchParams(location.search).get('plan');
const prefilled = planId ? loadSavedPlan(planId) : Promise.resolve(prefillFromUrl());

prefilled.then((ready) => {
  if (ready) calculate();
});
