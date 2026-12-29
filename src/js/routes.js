// Каталог маршрутів: пошук, фільтри, сортування, «Показати ще».
// Увесь каталог уже в браузері, тож фільтри діють миттєво, без запитів до сервера.
// Стан фільтрів зберігається в адресі (routes.html?region=gorgany&difficulty=easy),
// тому посиланням можна поділитися, а кнопка «Назад» працює.
import { loadData, el, routeCard, routesWord, loadError } from './data.js';
import { revealOnScroll } from './site.js';
import { t } from './i18n.js';

// Телефон: дві колонки, тож одразу всі 12 маршрутів (6 рядків); ширший екран — по 9 (3 ряди по 3)
const PAGE_SIZE = window.matchMedia('(max-width: 39.99em)').matches ? 12 : 9;
const grid = document.getElementById('routes-grid');
const status = document.getElementById('routes-status');
const form = document.getElementById('route-filters');
const more = document.getElementById('routes-more');
const filtersToggle = document.getElementById('filters-toggle');
const filtersCount = document.getElementById('filters-count');

let allRoutes = [];
let regionNames = {};
let shown = PAGE_SIZE;

const SORTERS = {
  popular: (a, b) => b.popularity - a.popularity,
  days: (a, b) => a.days - b.days || a.distanceKm - b.distanceKm,
  distance: (a, b) => a.distanceKm - b.distanceKm,
  peak: (a, b) => b.peakM - a.peakM,
};

function matchesDays(route, value) {
  if (value === '1') return route.days === 1;
  if (value === '2-3') return route.days >= 2 && route.days <= 3;
  return true;
}

// Пошук без урахування регістру й апострофів: «хомяк» знайде «Хом'як»
const normalize = (s) => s.toLowerCase().replace(/['ʼ’`]/g, '').trim();

// Шукаємо і за українською назвою, і за перекладом: англійською людина вводить «Hoverla»
function searchText(route) {
  const names = [route.name, regionNames[route.region], route.start];
  return normalize([...names, ...names.map(t)].join(' '));
}

function readFilters() {
  const data = new FormData(form);
  return {
    q: normalize(String(data.get('q') || '')),
    region: data.get('region') || 'all',
    difficulty: data.get('difficulty') || 'all',
    days: data.get('days') || 'all',
    sort: SORTERS[data.get('sort')] ? data.get('sort') : 'popular',
  };
}

function filtered({ q, region, difficulty, days, sort }) {
  return allRoutes
    .filter((r) =>
      (!q || searchText(r).includes(q)) &&
      (region === 'all' || r.region === region) &&
      (difficulty === 'all' || r.difficulty === difficulty) &&
      matchesDays(r, days))
    .sort(SORTERS[sort]);
}

function showEmpty() {
  status.textContent = 'Таких маршрутів поки немає';
  const empty = el('li', 'card col-span-full p-10 text-center');
  const reset = el('button', 'btn-ghost btn-sm mt-4', 'Скинути фільтри');
  reset.type = 'button';
  reset.addEventListener('click', () => {
    form.reset();
    status.tabIndex = -1; // кнопка зникає разом із карткою — фокус переходить на «Знайдено …»
    status.focus();
  });
  empty.append(el('p', '', 'Спробуй іншу складність чи тривалість – або подивись усі маршрути.'), reset);
  grid.replaceChildren(empty);
  more.hidden = true;
}

function cardItem(route) {
  const item = el('li');
  item.dataset.reveal = '';
  item.append(routeCard(route, regionNames, { headingLevel: 'h2' }));
  return item;
}

/** Показує знайдені маршрути: замінює сітку або (append) дописує картки, яких ще не видно. */
function render(append = false) {
  const routes = filtered(readFilters());
  if (!routes.length) return showEmpty();
  status.textContent = `Знайдено ${routes.length} ${routesWord(routes.length)}`;
  const items = routes.slice(append ? grid.children.length : 0, shown).map(cardItem);
  if (append) grid.append(...items);
  else grid.replaceChildren(...items);
  more.hidden = routes.length <= shown;
  revealOnScroll(grid);
}

// ---------- Синхронізація з адресою ----------
function writeUrl() {
  const { region, difficulty, days, sort } = readFilters();
  const params = new URLSearchParams();
  const q = form.elements.q.value.trim();
  if (q) params.set('q', q);
  if (region !== 'all') params.set('region', region);
  if (difficulty !== 'all') params.set('difficulty', difficulty);
  if (days !== 'all') params.set('days', days);
  if (sort !== 'popular') params.set('sort', sort);
  const query = params.toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

function readUrl() {
  const params = new URLSearchParams(location.search);
  const setRadio = (name, value) => {
    const input = form.querySelector(`input[name="${name}"][value="${CSS.escape(value || 'all')}"]`);
    if (input) input.checked = true;
  };
  form.elements.q.value = params.get('q') || '';
  const region = params.get('region');
  if ([...form.elements.region.options].some((o) => o.value === region)) form.elements.region.value = region;
  const sort = params.get('sort');
  if (SORTERS[sort]) form.elements.sort.value = sort;
  setRadio('difficulty', params.get('difficulty'));
  setRadio('days', params.get('days'));
}

function update() {
  shown = PAGE_SIZE;
  writeUrl();
  countFilters();
  if (allRoutes.length) render(); // ще вантажаться або не завантажились: стан чи «Спробувати ще раз» лишається
}

// ---------- Телефон: фільтри під кнопкою ----------
// На кнопці — скільки фільтрів увімкнено, щоб було видно, що каталог звужено, навіть коли панель згорнута
function countFilters() {
  const { region, difficulty, days } = readFilters();
  const count = [region !== 'all', difficulty !== 'all', days !== 'all'].filter(Boolean).length;
  filtersCount.textContent = String(count);
  filtersCount.hidden = count === 0;
}
filtersToggle.addEventListener('click', () => {
  const open = form.classList.toggle('is-open');
  filtersToggle.setAttribute('aria-expanded', String(open));
});

// ---------- Старт ----------
async function init() {
  grid.setAttribute('aria-busy', 'true');
  status.textContent = 'Завантажуємо маршрути…';
  try {
    const data = await loadData();
    allRoutes = data.routes;
    regionNames = data.regionNames;
    readUrl();
    // «Назад» із картки: стільки ж карток і те саме місце, що було
    const { shown: before, scrollY } = history.state || {};
    if (before) shown = before;
    render();
    countFilters();
    if (scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' });
  } catch (error) {
    console.warn('Не вдалося завантажити data.json:', error);
    status.textContent = 'Не вдалося завантажити маршрути';
    const item = el('li', 'col-span-full');
    item.append(loadError(init));
    grid.replaceChildren(item);
  } finally {
    grid.setAttribute('aria-busy', 'false');
  }
}

// Пошук оновлюється через input нижче; його change (втрата фокусу) перемалював би картки посеред кліку по них
form.addEventListener('change', (event) => event.target !== form.elements.q && update());
form.elements.sort.addEventListener('change', update); // стоїть поза формою, тож його подія до неї не доходить
let typing;
form.elements.q.addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(update, 200);
});
form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('reset', () => setTimeout(update));
more.addEventListener('click', () => {
  const firstNew = grid.children.length;
  shown += PAGE_SIZE;
  render(true);
  // Фокус на першу нову картку — щоб клавіатура не «губилася»
  grid.children[firstNew]?.querySelector('a')?.focus();
});
window.addEventListener('pagehide', () => history.replaceState({ shown, scrollY: window.scrollY }, ''));

init();
