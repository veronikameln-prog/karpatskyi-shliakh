// Завантаження каталогу (регіони, маршрути, відгуки) і спільні «будівельники» карток,
// які використовують кілька сторінок.
// Спершу дані беруться з бекенду (GET /api/catalog — той самий формат), а якщо він недоступний —
// з data/data.json. Запит робиться один раз, далі всі модулі отримують ту саму відповідь.
import { API_BASE, apiGet, shortDash } from './api.js';

let cache = null;
// Безкоштовний сервер «засинає» й прокидається до хвилини. Довше за цей час картки не чекають — беруть data.json
const PATIENCE = 1000;

async function loadLocal() {
  const response = await fetch('data/data.json');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function loadData() {
  if (!cache) {
    cache = (async () => {
      const fromApi = API_BASE
        ? apiGet('/catalog').catch((error) => console.warn('API недоступний, беремо data/data.json:', error))
        : null;
      let data = await Promise.race([fromApi, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
      let source = 'api';
      if (!data) {
        try {
          data = await loadLocal();
          source = 'local';
        } catch (error) {
          // Файл не завантажився, але сервер ще може відповісти
          data = await fromApi;
          if (!data) throw error;
        }
      }
      data = JSON.parse(shortDash(JSON.stringify(data)));
      if (!Array.isArray(data.routes) || !Array.isArray(data.regions)) throw new Error('Неправильний формат даних');
      // Звідки прийшли дані: 'api' — каталог може фільтрувати маршрути на сервері
      data.source = source;
      data.regionNames = Object.fromEntries(data.regions.map((r) => [r.id, r.name]));
      return data;
    })();
    // Якщо запит не вдався — наступна спроба зробить новий запит
    cache.catch(() => {
      cache = null;
    });
  }
  return cache;
}

export const DIFFICULTY_LABELS = { easy: 'Легкий', medium: 'Середній', hard: 'Складний' };

/** Створює елемент із класами й текстом. Текст — лише через textContent (безпечно). */
export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Ставить фото: для кожного з assets/img/photos є копії 800–2560 px (scripts/make-photos.mjs), браузер бере потрібну сам.
 * sizes — ширина цілого кадру, а не рамки: коли рамка вища за фото, object-fit збільшує його, і мала копія розмилася б.
 */
export const PHOTO_WIDTHS = [800, 1280, 1920, 2560];
/** Картка: рамка близько 380×470 px на комп'ютері й 280×350 px на телефоні, кадр 16:9 у ній ширший. */
const CARD_SIZES = '(min-width: 48em) 53rem, 110vw';
export function setPhoto(img, src, sizes = '(max-aspect-ratio: 1) 150vw, 100vw') {
  img.src = src;
  const match = /^(assets\/img\/photos\/.+?)\.(?:jpe?g|webp)$/.exec(src || '');
  if (match) {
    img.srcset = PHOTO_WIDTHS.map((width) => `${match[1]}-${width}.webp ${width}w`).join(', ');
    img.sizes = sizes;
  } else {
    img.removeAttribute('srcset');
  }
}

function plural(n, one, few, many) {
  const last = n % 10;
  const lastTwo = n % 100;
  if (last === 1 && lastTwo !== 11) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
}

export const daysLabel = (n) => `${n} ${plural(n, 'день', 'дні', 'днів')}`;
export const peopleLabel = (n) => `${n} ${plural(n, 'людина', 'людини', 'людей')}`;
export const routesWord = (n) => plural(n, 'маршрут', 'маршрути', 'маршрутів');
export const reviewsLabel = (n) => `${n} ${plural(n, 'відгук', 'відгуки', 'відгуків')}`;

// Іконки — сталі рядки в коді (не дані з мережі), тому їх безпечно вставляти як SVG
export const ICONS = {
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  peak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m2 20 7-12 4 6 3-4 6 10H2Z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

export function icon(name, className = 'h-4 w-4') {
  const span = el('span', `inline-block shrink-0 ${className}`);
  span.innerHTML = ICONS[name];
  return span;
}

export const routeUrl = (route) => `route-${encodeURIComponent(route.id)}.html`;

function stat(iconName, text, label) {
  const item = el('li', 'flex items-center gap-1.5');
  // Підпис чують лише читалки екрана: «Тривалість: 1 день» (aria-label на звичайному span вони ігнорують)
  item.append(icon(iconName, 'h-4 w-4 text-[#FFD28A]'), el('span', 'sr-only', `${label}: `), el('span', '', text));
  return item;
}

/** peakM — висота мети. До озера й водоспаду стежка місцями піднімається вище, тож «Найвища точка» була б неправдою. */
export const peakLabel = ({ coords }) => (/^(Озеро|Водоспад) /.test(coords?.peakName) ? 'Висота мети' : 'Найвища точка');

/** Картка маршруту (Головна, Маршрути, «Схожі маршрути»). */
export function routeCard(route, regionNames = {}, { headingLevel = 'h3' } = {}) {
  const article = el('article', 'route-tile');
  const img = el('img');
  // 90vw, а не 100: телефони з екраном 2x беруть копію 720 px, 3x — 1080 px замість повного фото
  setPhoto(img, route.image, CARD_SIZES);
  img.alt = '';
  img.width = 480;
  img.height = 600;
  img.loading = 'lazy';
  img.decoding = 'async';

  const body = el('div', 'route-tile-body');
  const title = el(headingLevel, 'route-tile-title');
  const link = el('a', '', route.name);
  link.href = routeUrl(route);
  title.append(link);

  const stats = el('ul', 'route-tile-stats');
  stats.append(
    stat('clock', daysLabel(route.days), 'Тривалість'),
    stat('pin', `${route.distanceKm} км`, 'Відстань'),
    stat('peak', `${route.peakM} м`, peakLabel(route)),
  );

  body.append(title, el('p', 'route-tile-region', regionNames[route.region] || ''), stats);
  article.append(img, el('span', `badge badge-${route.difficulty}`, DIFFICULTY_LABELS[route.difficulty]), body);
  return article;
}

/** Повідомлення про помилку завантаження з кнопкою «Спробувати ще раз». */
export function loadError(onRetry, text = 'Не вдалося завантажити дані. Перевір інтернет і спробуй ще раз.') {
  const box = el('div', 'card col-span-full p-6 text-center');
  const retry = el('button', 'btn-ghost btn-sm mt-4', 'Спробувати ще раз');
  retry.type = 'button';
  retry.addEventListener('click', onRetry);
  box.append(el('p', '', text), retry);
  return box;
}
