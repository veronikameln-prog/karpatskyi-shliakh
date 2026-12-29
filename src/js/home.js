// Головна: популярні маршрути з data.json, відгуки з API (запасний варіант — data.json), безперервна стрічка відгуків, підйом на вершину (ascent.js).
import { loadData, el, daysLabel, routeUrl, loadError, setPhoto } from './data.js';
import { t } from './i18n.js';
import { api } from './api.js';
import { initAscent } from './ascent.js';
import { hasFastWebGL } from './webgl.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let popularDone;
const popularReady = new Promise((done) => { popularDone = done; });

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

/** «Назад» і оновлення: браузер відновлює місце ще на короткій сторінці, без карти й маршрутів, і потрапляє не туди. Повертаємо самі. */
function comeBack() {
  const place = history.state?.scrollY;
  if (!place) return;
  const root = document.documentElement;
  const jump = () => window.scrollTo({ top: place, behavior: 'instant' });
  root.style.overflowAnchor = 'none'; // інакше маршрути, що додаються нижче, зсунули б екран
  jump();
  const reached = window.scrollY;
  popularReady.then(() => {
    if (Math.abs(window.scrollY - reached) < 5) jump(); // людина ще не гортала сама
    root.style.overflowAnchor = '';
  });
}

// Карта важить кілька мегабайтів, тож людям з економією трафіку лишаємо картки
if (hasFastWebGL() && !reduceMotion && !navigator.connection?.saveData) {
  showMap(true); // одразу, щоб висота сторінки не стрибала під час гортання
  comeBack();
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

// ---------- Обери свою гору: великі назви, активна міняє фото ----------
const popular = document.getElementById('popular-routes');
const popularPhotos = document.getElementById('popular-photos');

async function renderPopular() {
  popular.setAttribute('aria-busy', 'true');
  try {
    const data = await loadData();
    const top = [...data.routes].sort((a, b) => b.popularity - a.popularity).slice(0, 5);
    const facts = (route) => `${daysLabel(route.days)} · ${route.distanceKm} км · ${route.peakM} м`;
    popular.replaceChildren(
      ...top.map((route) => {
        const item = el('li');
        const link = el('a', 'choose-name', route.name.replace(/ із .+/, '')); // «Говерла із Заросляка» → «Говерла»
        link.href = routeUrl(route);
        link.append(el('span', 'sr-only', facts(route)));
        item.append(link);
        return item;
      }),
    );
    popularPhotos.replaceChildren(
      ...top.map((route) => {
        const figure = el('figure');
        const img = el('img');
        setPhoto(img, route.image, '(min-width: 48em) 60rem, 130vw');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        figure.append(img, el('figcaption', '', facts(route)));
        return figure;
      }),
    );
    initChoice();
  } catch (error) {
    console.warn('Не вдалося завантажити маршрути:', error);
    const item = el('li');
    item.append(loadError(renderPopular));
    popular.replaceChildren(item);
  } finally {
    popular.setAttribute('aria-busy', 'false');
  }
}

/** Активна та гора, на яку наведено мишку чи фокус, а без них — найближча до середини екрана під час гортання. */
function initChoice() {
  const names = [...popular.querySelectorAll('.choose-name')];
  const photos = [...popularPhotos.children];
  const show = (active) => [names, photos].forEach((list) => list.forEach((node, i) => node.classList.toggle('is-active', i === active)));
  let held = false; // людина сама вибрала — гортання не перебиває
  const follow = () => {
    if (held) return;
    // На телефоні фото прилипає вгорі, тож читають нижче середини
    const line = window.innerHeight * (window.matchMedia('(min-width: 48em)').matches ? 0.5 : 0.68);
    const away = names.map((name) => {
      const box = name.getBoundingClientRect();
      return Math.abs(box.top + box.height / 2 - line);
    });
    show(away.indexOf(Math.min(...away)));
  };
  names.forEach((name, i) => ['pointerenter', 'focus'].forEach((type) => name.addEventListener(type, (event) => {
    if (event.pointerType === 'touch') return;
    held = true;
    show(i);
  })));
  popular.addEventListener('pointerleave', () => { held = false; });
  popular.addEventListener('focusout', () => { held = false; });
  window.addEventListener('scroll', follow, { passive: true });
  follow();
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
renderPopular().then(popularDone);
renderReviews();
