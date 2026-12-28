// Відгуки на сторінці маршруту: список із пагінацією (GET) і форма з премодерацією (POST).
import { api, newIdempotencyKey } from './api.js';
import { el, reviewsLabel } from './data.js';
import { validateField } from './form.js';
import { track } from './analytics.js';
import { getToken, getUser } from './session.js';
import { LOCALE } from './i18n.js';

const TEXT = { min: 20, max: 800 }; // ті самі межі, що в API (src/schemas/reviews.ts)
const DATE = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });

const stars = (rating) => {
  const node = el('span', 'text-amber-500', '★'.repeat(rating) + '☆'.repeat(5 - rating));
  node.setAttribute('role', 'img'); // зірочки — картинка з підписом, а не текст для читання
  node.setAttribute('aria-label', `Оцінка: ${rating} з 5`);
  return node;
};

function reviewItem(review) {
  const li = el('li', 'card p-5');
  const head = el('div', 'flex flex-wrap items-center justify-between gap-2');
  const who = el('div', 'flex items-center gap-3');
  who.append(el('span', 'font-semibold text-heading', review.name), stars(review.rating));
  // Позначка для відгуків, написаних з акаунта на сайті (а не анонімно)
  if (review.fromAccount) {
    const badge = el('span', 'rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted', '✓ з акаунта');
    badge.title = 'Автор написав відгук, увійшовши в акаунт на сайті';
    who.append(badge);
  }
  const time = el('time', 'text-xs text-muted', DATE.format(new Date(review.publishedAt)));
  time.dateTime = review.publishedAt;
  head.append(who, time);
  // Текст — лише через textContent; переноси рядків зберігає whitespace-pre-line
  li.append(head, el('p', 'mt-3 whitespace-pre-line [overflow-wrap:anywhere]', review.text));
  return li;
}

function validateReview(name, value) {
  if (name === 'name') return validateField('name', value);
  if (name === 'rating') return value ? '' : 'Обери оцінку від 1 до 5.';
  const text = value.trim();
  if (text.length < TEXT.min) return `Розкажи трохи більше — щонайменше ${TEXT.min} символів.`;
  if (text.length > TEXT.max) return `Максимум ${TEXT.max} символів.`;
  return '';
}

export function initReviews(routeId) {
  const $ = (id) => document.getElementById(id);
  const list = $('reviews-list');
  const status = $('reviews-status');
  const summary = $('reviews-summary');
  const more = $('reviews-more');
  const form = $('review-form');
  if (!list || !form) return;

  // ---------- Список ----------
  let page = 1;
  const base = `/routes/${encodeURIComponent(routeId)}/reviews`;

  async function load() {
    const shown = page === 1 ? 0 : list.children.length;
    more.disabled = true;
    try {
      const { items, total, hasNext, rating } = await api(`${base}?page=${page}&limit=5`);
      if (page === 1) list.replaceChildren();
      list.append(...items.map(reviewItem));
      if (rating.count) {
        summary.replaceChildren(
          el('span', 'font-sans text-3xl font-bold text-heading', rating.average.toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })),
          stars(Math.round(rating.average)),
          el('span', 'text-sm text-muted', reviewsLabel(rating.count)),
        );
      }
      status.textContent = total ? '' : 'Відгуків ще немає — стань першим!';
      more.hidden = !hasNext;
      page += 1;
      // «Показати ще» вимикалась на час запиту й втратила фокус — передаємо його першому новому відгуку
      const firstNew = shown && list.children[shown];
      if (firstNew) {
        firstNew.tabIndex = -1;
        firstNew.focus({ preventScroll: true });
      }
    } catch (error) {
      status.textContent = error.code === 'unavailable' || error.code === 'network'
        ? 'Відгуки зараз недоступні. Спробуй оновити сторінку пізніше.'
        : error.message;
    } finally {
      list.setAttribute('aria-busy', 'false');
      more.disabled = false;
    }
  }
  more.addEventListener('click', load);
  load();

  // ---------- Форма ----------
  const formStatus = $('review-form-status');
  const submit = form.querySelector('[type="submit"]');
  const count = $('r-text-count');
  const FIELDS = ['rating', 'name', 'text'];
  let idempotencyKey = null;

  const valueOf = (name) => (name === 'rating' ? form.elements.rating.value : form.elements[name].value);
  const showError = (name, message) => {
    $(`r-${name}-error`).textContent = message;
    const target = name === 'rating' ? form.querySelector('.star-rating') : form.elements[name];
    if (message) target.setAttribute('aria-invalid', 'true');
    else target.removeAttribute('aria-invalid');
  };

  // Хто увійшов — не вводить ім'я вдруге, а відгук потрапить у «Мої відгуки» в акаунті
  const prefillName = () => {
    const user = getToken() ? getUser() : null;
    if (user && !form.elements.name.value) form.elements.name.value = user.name;
  };
  prefillName();

  form.elements.text.addEventListener('input', () => {
    count.textContent = `${form.elements.text.value.trim().length} / ${TEXT.max}`;
  });
  form.addEventListener('input', (event) => {
    idempotencyKey = null;
    if (FIELDS.includes(event.target.name) && $(`r-${event.target.name}-error`).textContent) {
      showError(event.target.name, validateReview(event.target.name, valueOf(event.target.name)));
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    formStatus.textContent = '';
    formStatus.className = 'mt-3 text-center text-sm font-medium empty:hidden';
    const problems = FIELDS.map((name) => {
      const message = validateReview(name, valueOf(name));
      showError(name, message);
      return message;
    });
    if (problems.some(Boolean)) {
      const invalid = form.querySelector('[aria-invalid="true"]');
      (invalid.querySelector('input') ?? invalid).focus(); // оцінка — це група зірочок, фокус отримує перша
      return;
    }

    idempotencyKey ??= newIdempotencyKey();
    submit.disabled = true;
    submit.textContent = 'Надсилаємо…';
    try {
      const response = await api(base, {
        method: 'POST',
        idempotencyKey,
        token: getToken() ?? undefined,
        body: {
          name: valueOf('name').trim(),
          rating: Number(valueOf('rating')),
          text: valueOf('text').trim(),
          website: form.elements.website.value,
        },
      });
      form.reset();
      prefillName();
      idempotencyKey = null;
      count.textContent = `0 / ${TEXT.max}`;
      formStatus.classList.add('text-accent');
      formStatus.textContent = response.message;
      track('review_sent', { route: routeId });
    } catch (error) {
      if (error.fields) Object.entries(error.fields).forEach(([name, message]) => FIELDS.includes(name) && showError(name, message));
      formStatus.classList.add('text-red-700', 'dark:text-red-300');
      formStatus.textContent = error.fields ? 'Перевір поля форми.' : error.message;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Надіслати відгук';
    }
  });
}
