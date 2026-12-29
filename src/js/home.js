// Головна: карта регіонів, відгуки з API (запасний варіант — data.json), безперервна стрічка відгуків, підйом на вершину (ascent.js).
import { loadData, el, routeUrl } from './data.js';
import { t } from './i18n.js';
import { api } from './api.js';
import { initAscent } from './ascent.js';
import { hasFastWebGL } from './webgl.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Регіони: 3D-карта, а де вона не потягне чи не запуститься — картки ----------
const map = document.getElementById('regions-map');
const cards = document.getElementById('regions-cards');
const showMap = (on) => { map.hidden = !on; cards.hidden = on; };

/** Хребет із карток виростає, коли до нього догортали (рух — у input.css, .is-risen). */
function raiseCards() {
  const list = document.getElementById('home-regions');
  if (reduceMotion) return;
  list.classList.add('is-waiting');
  new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    list.classList.replace('is-waiting', 'is-risen');
  }, { threshold: 0.4 }).observe(list);
}

// Карта важить кілька мегабайтів, тож людям з економією трафіку лишаємо картки
if (hasFastWebGL() && !reduceMotion && !navigator.connection?.saveData) {
  showMap(true); // одразу, щоб висота сторінки не стрибала під час гортання
  // «Назад» і оновлення: браузер відновив місце ще на короткій сторінці без карти, тож повертаємо його самі
  if (history.state?.scrollY) window.scrollTo({ top: history.state.scrollY, behavior: 'instant' });
  window.addEventListener('pagehide', () => history.replaceState({ ...history.state, scrollY: window.scrollY }, ''));
  new IntersectionObserver(async ([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    try {
      const { startRegionsMap } = await import('./regions-map.js');
      await startRegionsMap(map);
    } catch (error) {
      console.warn('3D-карта не запустилася, показуємо картки:', error);
      showMap(false);
      raiseCards();
    }
  }, { rootMargin: '1200px' }).observe(map);
  // Розмите скло шапки над рухомою картою забирало третину кадрів
  new IntersectionObserver(([entry]) => document.documentElement.classList.toggle('over-map', entry.isIntersecting)).observe(map);
} else {
  raiseCards();
}

// ---------- Відгуки: безперервна стрічка ----------
const reviewsList = document.getElementById('reviews-list');
const reviewsStatus = document.getElementById('reviews-status');

function initials(name) {
  return name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
}

function reviewSlide(review, route) {
  // Відступ — padding-right у кожної картки (а не gap), тож дві копії разом рівно вдвічі ширші за одну: зсув -50% без стрибка
  const item = el('li', 'shrink-0 pr-5 md:pr-6');
  const figure = el('figure', 'card flex h-full w-[290px] flex-col p-6 transition duration-300 hover:-translate-y-1 hover:border-accent/50 hover:shadow-[0_18px_36px_-18px_rgb(22_52_40/0.4)] focus-visible:-translate-y-1 sm:w-[360px]');
  figure.tabIndex = 0; // з клавіатури теж можна «виділити» відгук — стрічка зупиниться

  const head = el('figcaption', 'flex items-center gap-3');
  const avatar = el('span', 'grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-accent text-sm font-bold text-accent', initials(t(review.name)));
  avatar.setAttribute('aria-hidden', 'true');
  const who = el('span', 'min-w-0');
  const stars = el('span', 'block text-amber-500', '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating));
  stars.setAttribute('role', 'img'); // зірочки — картинка з підписом, а не текст для читання
  stars.setAttribute('aria-label', `Оцінка: ${review.rating} з 5`);
  who.append(el('span', 'block font-semibold text-heading', review.name), stars);
  head.append(avatar, who);

  const quote = el('blockquote', 'mt-4 flex-1 text-sm');
  quote.append(el('p', '[overflow-wrap:anywhere]', `«${t(review.text)}»`));

  const where = el('p', 'mt-4 border-t border-line pt-3 text-xs text-muted');
  if (route) {
    const link = el('a', 'font-semibold text-accent underline-offset-4 hover:underline', route.name);
    link.href = routeUrl(route);
    where.append(document.createTextNode('Маршрут: '), link);
  }
  figure.append(head, quote, where);
  item.append(figure);
  return item;
}

async function renderReviews() {
  try {
    // Просимо відгуки одразу, а не після каталогу: сонний сервер не затримує їх двічі
    const featured = api('/reviews/featured?limit=10', { timeout: 4000 }).catch(() => null);
    const data = await loadData();
    const byId = Object.fromEntries(data.routes.map((r) => [r.id, r]));
    // Схвалені модератором відгуки з бекенду; без нього (локальний перегляд статики) — демо з data.json
    const live = await featured;
    const reviews = live ?? (Array.isArray(data.reviews) ? data.reviews : []);
    if (!reviews.length) {
      reviewsStatus.textContent = 'Відгуків поки немає.';
      return;
    }
    const items = reviews.map((r) => reviewSlide(r, byId[r.route]));
    // Друга копія потрібна, щоб стрічка йшла по колу без розриву; для екранних читачів і Tab її немає
    const copies = reduceMotion ? [] : items.map((item) => {
      const copy = item.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      copy.inert = true;
      return copy;
    });
    reviewsList.replaceChildren(...items, ...copies);
    reviewsStatus.textContent = live ? 'Відгуки проходять модерацію перед публікацією.' : 'Демонстраційні відгуки для навчального проєкту.';
  } catch (error) {
    console.warn('Не вдалося завантажити відгуки:', error);
    reviewsStatus.textContent = 'Не вдалося завантажити відгуки. Онови сторінку трохи згодом.';
  }
}

// Фокус із клавіатури: картка може стояти за краєм екрана — підсуваємо її, а після виходу повертаємо стрічку на місце
const marquee = reviewsList.parentElement;
reviewsList.addEventListener('focusin', (event) => {
  if (event.target.matches(':focus-visible')) event.target.closest('li').scrollIntoView({ inline: 'center', block: 'nearest' });
});
reviewsList.addEventListener('focusout', (event) => {
  if (!reduceMotion && !reviewsList.contains(event.relatedTarget)) marquee.scrollLeft = 0;
});

initAscent();
renderReviews();
