// Спільний код для всіх сторінок: тема, меню, рік у футері, анімація появи блоків.
import { initTheme } from './theme.js';
import { initMenu } from './menu.js';
import { initLangSwitch } from './i18n.js';
import { initRail } from './rail.js';
import { updateAccountLinks } from './session.js';
import { initConsent } from './consent.js';

initTheme();
initMenu();
initLangSwitch();
updateAccountLinks();
initConsent();

const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

// ---------- Поява блоків під час прокрутки ----------
// Вбудований у браузер IntersectionObserver, без бібліотек.
// Блоки, що з'явились на екрані разом, проявляються по черзі з кроком 90 мс.
export function revealOnScroll(root = document) {
  const items = [...root.querySelectorAll('[data-reveal]:not(.is-in)')];
  if (!items.length) return;
  const show = (node) => node.classList.add('is-in');

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    items.forEach(show);
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting).forEach((entry, i) => {
      observer.unobserve(entry.target);
      setTimeout(() => show(entry.target), i * 90);
    });
  }, { rootMargin: '0px 0px -10% 0px' });
  items.forEach((node) => observer.observe(node));
}

revealOnScroll();

// ---------- Горизонтальні стрічки карток на телефоні (.m-rail) ----------
// data-rail-autoplay="3000" — стрічка гортається сама кожні 3 с, доки людина її не торкнеться
document.querySelectorAll('.m-rail').forEach((list) => initRail(list, { autoplay: Number(list.dataset.railAutoplay) || 0 }));

// ---------- Перехід «картка → маршрут»: фото картки розростається у фото героя ----------
// Сам перехід між сторінками робить браузер (@view-transition у CSS); тут лише позначаємо, яке фото веде далі.
document.addEventListener('click', (event) => {
  const photo = event.target.closest('.route-tile a')?.closest('.route-tile').querySelector('img');
  if (!photo) return;
  document.querySelectorAll('#route-hero, .route-tile img').forEach((img) => { img.style.viewTransitionName = 'none'; });
  photo.style.viewTransitionName = 'route-photo';
});
