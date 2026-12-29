// Інтерфейс конструктора походу: читає форму, показує помилки й результат.
// Уся математика — у planner-calc.js (покрита автотестами).
import { validateTrip, calculateTrip, matchRoutes, formatUAH, plannerUrl, LIMITS } from './planner-calc.js';
import { loadData, el, icon, routeUrl, DIFFICULTY_LABELS, daysLabel, peopleLabel } from './data.js';
import { track } from './analytics.js';
import { api, newIdempotencyKey } from './api.js';
import { clearSession, getToken } from './session.js';
import { openTripRequest } from './trip-request.js';
import { checkTripTitle, tripTitleField } from './trip-title.js';

const form = document.getElementById('planner-form');
const result = document.getElementById('planner-result');
const emptyState = result.querySelector('[data-result-empty]');
const body = result.querySelector('[data-result-body]');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const NOTE_STYLES = {
  warning: 'border-red-300 bg-red-50 text-red-900 dark:border-red-400/40 dark:bg-red-400/10 dark:text-red-100',
  tip: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-100',
  info: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-400/40 dark:bg-sky-400/10 dark:text-sky-100',
};
const NOTE_TITLES = { warning: 'Увага', tip: 'Порада', info: 'До відома' };

let calculatedOnce = false; // уже натискали «Розрахувати» (навіть з помилкою в полях)
let regionNames = {};

// ---------- Читання форми ----------
function readForm() {
  const data = new FormData(form);
  return {
    region: data.get('region'),
    days: data.get('days'),
    people: data.get('people'),
    difficulty: data.get('difficulty'),
    stay: data.get('stay'),
    extras: data.getAll('extras'),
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
  body.replaceChildren();
  body.hidden = true;
  emptyState.hidden = false;
}

function renderInvalid() {
  emptyState.hidden = true;
  body.hidden = false;
  body.replaceChildren(
    el('p', `mt-4 rounded-xl border p-4 text-sm ${NOTE_STYLES.warning}`, 'Виправ поля, позначені червоним, – і ми одразу порахуємо похід.'),
  );
}

function renderTrip(values, trip) {
  const region = values.region === 'any' ? 'будь-який регіон' : regionNames[values.region] || values.region;
  const summary = [daysLabel(values.days), peopleLabel(values.people), region, DIFFICULTY_LABELS[values.difficulty].toLowerCase()].join(' · ');

  const price = el('div', 'mt-5');
  price.append(
    el('p', 'font-display text-5xl font-bold tabular-nums text-heading md:text-6xl', formatUAH(trip.perPerson)),
    el('p', 'mt-1 text-sm text-muted', 'орієнтовно з особи'),
  );

  const total = el('p', 'mt-6 rounded-t-xl border border-b-0 border-line bg-surface-2 px-4 py-3 font-semibold text-heading', `Разом на групу: ${formatUAH(trip.total)}`);
  const breakdown = el('dl', 'divide-y divide-line rounded-b-xl border border-line px-4 text-sm');
  trip.lines.forEach((line) => {
    const row = el('div', 'flex justify-between gap-4 py-2.5');
    row.append(el('dt', 'text-muted', line.label), el('dd', 'shrink-0 font-medium tabular-nums', formatUAH(line.amount)));
    breakdown.append(row);
  });

  const nodes = [el('p', 'mt-1 text-sm text-muted', summary), price, total, breakdown];

  if (trip.notes.length) {
    const list = el('ul', 'mt-5 space-y-3');
    list.setAttribute('aria-label', 'Попередження і поради');
    trip.notes.forEach((note) => {
      const item = el('li', `rounded-xl border p-3 text-sm ${NOTE_STYLES[note.type]}`);
      item.append(el('strong', 'font-semibold', `${NOTE_TITLES[note.type]}: `), document.createTextNode(note.text));
      list.append(item);
    });
    nodes.push(list);
  }

  const routesBox = el('div', 'mt-6');
  routesBox.append(el('h3', 'font-sans text-base font-bold', 'Маршрути для тебе'));
  const routesSlot = el('div', 'mt-2');
  routesSlot.append(el('p', 'text-sm text-muted', 'Підбираємо маршрути…'));
  routesBox.append(routesSlot);
  nodes.push(routesBox, requestBlock(values, `${summary} · ${formatUAH(trip.total)}`), shareBlock(values));

  emptyState.hidden = true;
  body.hidden = false;
  body.replaceChildren(...nodes);

  fillRoutes(routesSlot, values);
}

async function fillRoutes(slot, values) {
  try {
    const data = await loadData();
    regionNames = data.regionNames;
    const { routes, relaxed } = matchRoutes(data.routes, values);
    const nodes = [];

    if (relaxed === 'difficulty') {
      nodes.push(el('p', 'mb-2 text-sm text-muted', 'Точного збігу немає – ось маршрути іншої складності.'));
    } else if (relaxed === 'region' && routes.length) {
      nodes.push(el('p', 'mb-2 text-sm text-muted', 'На твою кількість днів тут маршрутів немає – ось варіанти в інших регіонах.'));
    }

    if (!routes.length) {
      nodes.push(el('p', 'text-sm', 'Під ці параметри маршрутів поки немає. Спробуй додати днів або змінити складність.'));
    } else {
      const list = el('ul', 'divide-y divide-line');
      routes.slice(0, 4).forEach((route) => {
        const link = el('a', 'flex items-center justify-between gap-3 py-2.5 hover:text-accent');
        link.href = routeUrl(route);
        const text = el('span', 'min-w-0 text-sm');
        text.append(
          el('span', 'block font-medium', route.name),
          el('span', 'block text-xs text-muted', `${DIFFICULTY_LABELS[route.difficulty]} · ${daysLabel(route.days)} · ${route.distanceKm} км`),
        );
        link.append(text, icon('arrow', 'h-4 w-4'));
        const item = el('li');
        item.append(link);
        list.append(item);
      });
      nodes.push(list);
    }
    slot.replaceChildren(...nodes);
  } catch (error) {
    console.warn('Не вдалося завантажити маршрути:', error);
    const retry = el('button', 'btn-ghost btn-sm mt-3', 'Спробувати ще раз');
    retry.type = 'button';
    retry.addEventListener('click', () => {
      slot.replaceChildren(el('p', 'text-sm text-muted', 'Підбираємо маршрути…'));
      fillRoutes(slot, values);
    });
    slot.replaceChildren(el('p', 'text-sm', 'Не вдалося завантажити маршрути. Перевір інтернет – розрахунок вартості при цьому правильний.'), retry);
  }
}

// ---------- Заявка на похід: діалог з формою (trip-request.js) ----------
function requestBlock(values, summary) {
  const box = el('div', 'mt-6 rounded-2xl bg-surface-2 p-4 text-center');
  box.append(el('p', 'font-semibold text-heading', 'Хочеш піти в цей похід з нами?'));
  box.append(el('p', 'mt-1 text-sm text-muted', 'Надішли заявку – підберемо дати й зв\'яжемося з тобою.'));
  const button = el('button', 'btn-primary btn-sm mt-3 w-full', 'Надіслати заявку');
  button.type = 'button';
  button.addEventListener('click', () => openTripRequest(values, summary));
  box.append(button);
  return box;
}

// ---------- Збереження плану: POST /api/plans → коротке посилання planner.html?plan=… ----------
function shareBlock(values) {
  const box = el('div', 'mt-6 border-t border-line pt-5');
  const button = el('button', 'btn-ghost btn-sm w-full', 'Зберегти план і отримати посилання');
  button.type = 'button';
  const status = el('p', 'mt-2 text-center text-sm empty:hidden');
  status.setAttribute('role', 'status');
  const key = newIdempotencyKey(); // подвійне натискання не створить два плани

  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Зберігаємо…';
    try {
      const data = await api('/plans', { method: 'POST', body: values, idempotencyKey: key });
      const link = new URL(data.share, location.href).href;
      const field = el('input', 'field mt-1 py-2 text-sm');
      field.readOnly = true;
      field.value = link;
      field.setAttribute('aria-label', 'Посилання на план');
      field.addEventListener('focus', () => field.select());
      let copied = false;
      try {
        await navigator.clipboard.writeText(link);
        copied = true;
      } catch {
        /* буфер обміну недоступний — посилання все одно видно в полі */
      }
      status.textContent = copied ? 'Посилання скопійовано – надішли його друзям.' : 'План збережено. Скопіюй посилання:';
      button.replaceWith(status, field);
      status.className = 'text-sm text-muted';
      history.replaceState(null, '', `?plan=${data.id}`);
      track('planner_saved');
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
    }
  });
  box.append(button, status, accountSaveBlock(values));
  return box;
}

// ---------- «Мої походи»: POST /api/me/trips (лише для тих, хто увійшов) ----------
function accountSaveBlock(values) {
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

  const title = tripTitleField({ label: 'Назва походу (за бажанням)' });
  const button = el('button', 'btn-ghost btn-sm w-full', 'Зберегти в акаунт');
  button.type = 'button';
  const status = el('p', 'mt-2 text-center text-sm empty:hidden');
  status.setAttribute('role', 'status');
  let key = newIdempotencyKey(); // повторне натискання не збереже похід двічі
  title.input.addEventListener('input', () => {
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
      const body = { ...values, title: title.input.value.trim() || undefined };
      await api('/me/trips', { method: 'POST', body, token: getToken(), idempotencyKey: key });
      const done = el('p', 'text-center text-sm text-muted', 'Збережено в акаунт. ');
      const link = el('a', 'font-semibold text-accent underline-offset-2 hover:underline', 'Мої походи');
      link.href = 'account.html#trips';
      done.append(link);
      wrap.replaceChildren(done);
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
  try {
    const data = await api(`/plans/${encodeURIComponent(id)}`);
    const { input } = data;
    form.elements.region.value = input.region;
    form.elements.days.value = String(input.days);
    form.elements.people.value = String(input.people);
    for (const name of ['difficulty', 'stay']) {
      const radio = form.querySelector(`input[name="${name}"][value="${CSS.escape(input[name])}"]`);
      if (radio) radio.checked = true;
    }
    form.querySelectorAll('input[name="extras"]').forEach((box) => {
      box.checked = input.extras.includes(box.value);
    });
    return true;
  } catch (error) {
    emptyState.hidden = false;
    emptyState.replaceChildren(el('p', '', error.status === 404 ? 'Такого збереженого плану немає. Склади новий – це хвилина.' : error.message));
    return false;
  }
}

// Параметри — в адресі: розрахунок переживає оновлення сторінки й зміну мови, а посилання веде саме на нього
const keepInUrl = (values) => history.replaceState(null, '', plannerUrl(values));

// ---------- Події ----------
function calculate({ scroll } = { scroll: false }) {
  const { ok, errors, values } = validateTrip(readForm());
  showErrors(errors);
  calculatedOnce = true;

  if (!ok) {
    renderInvalid();
    return false;
  }
  renderTrip(values, calculateTrip(values));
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
  track('planner_calculate', { days: values.days, people: values.people }); // скільки разів реально рахують похід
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
      renderTrip(values, calculateTrip(values));
      keepInUrl(values);
    }, 250);
  } else if (event.type === 'change') {
    // Поле вже полишили з помилкою — не лишаємо поруч стару ціну
    showErrors(errors);
    renderInvalid();
  }
};
form.addEventListener('input', onChange);
form.addEventListener('change', onChange);

form.addEventListener('reset', () => {
  calculatedOnce = false;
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
  // «Мої походи» відкривають похід разом з послугами: &extras=guide,transfer
  if (params.has('extras')) {
    const extras = params.get('extras').split(',');
    form.querySelectorAll('input[name="extras"]').forEach((box) => {
      box.checked = extras.includes(box.value);
    });
  }
  return true;
}
const planId = new URLSearchParams(location.search).get('plan');
const prefilled = planId ? loadSavedPlan(planId) : Promise.resolve(prefillFromUrl());

// Назви регіонів підвантажуємо заздалегідь; якщо прийшли з іншої сторінки — рахуємо після цього
Promise.all([loadData().catch(() => null), prefilled]).then(([data, ready]) => {
  if (data) regionNames = data.regionNames;
  if (ready) calculate();
});
