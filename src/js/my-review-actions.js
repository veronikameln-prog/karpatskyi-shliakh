// «Мої відгуки»: змінити відгук (поки він на перевірці чи відхилений) і видалити будь-який свій.
// Опублікований уже перевірив модератор — його можна лише видалити й написати новий (так само вирішує API).
import { api } from './api.js';
import { getToken } from './session.js';
import { el } from './data.js';

const TEXT = { min: 20, max: 800 }; // ті самі межі, що в API (src/schemas/reviews.ts)
const RATINGS = [5, 4, 3, 2, 1];
let formCount = 0;

function checkText(value) {
  const text = value.trim();
  if (text.length < TEXT.min) return `Розкажи трохи більше — щонайменше ${TEXT.min} символів.`;
  if (text.length > TEXT.max) return `Максимум ${TEXT.max} символів.`;
  return '';
}

/** Кнопка видалення у два кроки без системного діалогу (як у «Моїх походах») */
function deleteButton(onConfirm) {
  const button = el('button', 'btn-ghost btn-sm', 'Видалити');
  button.type = 'button';
  let armed = false;
  let disarm;
  button.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      button.textContent = 'Точно видалити?';
      disarm = setTimeout(() => {
        armed = false;
        button.textContent = 'Видалити';
      }, 4000);
      return;
    }
    clearTimeout(disarm);
    armed = false;
    button.textContent = 'Видалити';
    onConfirm(button);
  });
  return button;
}

/** Форма зміни оцінки й тексту просто в картці відгуку */
function editForm(review, { onSaved, onCancel, onUnauthorized }) {
  formCount += 1;
  const ids = { rating: `mr-rating-${formCount}`, text: `mr-text-${formCount}`, error: `mr-error-${formCount}` };
  const form = el('form', 'mt-3 space-y-3');
  form.noValidate = true;

  const ratingLabel = el('label', 'field-label', 'Оцінка');
  ratingLabel.htmlFor = ids.rating;
  const rating = el('select', 'field');
  rating.id = ids.rating;
  rating.name = 'rating';
  for (const value of RATINGS) {
    const option = el('option', '', `${'★'.repeat(value)}${'☆'.repeat(5 - value)} (${value})`);
    option.value = String(value);
    option.selected = value === review.rating;
    rating.append(option);
  }

  const textLabel = el('label', 'field-label', 'Текст відгуку');
  textLabel.htmlFor = ids.text;
  const text = el('textarea', 'field min-h-28');
  text.id = ids.text;
  text.name = 'text';
  text.maxLength = TEXT.max;
  text.value = review.text;
  text.setAttribute('aria-describedby', ids.error);
  const error = el('p', 'field-error');
  error.id = ids.error;
  error.setAttribute('aria-live', 'polite');

  const note = el('p', 'text-xs text-muted', 'Після зміни відгук знову піде на перевірку.');
  const buttons = el('div', 'flex flex-wrap gap-2');
  const save = el('button', 'btn-primary btn-sm', 'Зберегти зміни');
  save.type = 'submit';
  const cancel = el('button', 'btn-ghost btn-sm', 'Скасувати');
  cancel.type = 'button';
  cancel.addEventListener('click', onCancel);
  buttons.append(save, cancel);

  const showError = (message) => {
    error.textContent = message;
    if (message) text.setAttribute('aria-invalid', 'true');
    else text.removeAttribute('aria-invalid');
  };
  text.addEventListener('input', () => error.textContent && showError(checkText(text.value)));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const problem = checkText(text.value);
    showError(problem);
    if (problem) return text.focus();
    save.disabled = true;
    save.textContent = 'Зберігаємо…';
    try {
      const updated = await api(`/me/reviews/${review.id}`, {
        method: 'PATCH',
        body: { rating: Number(rating.value), text: text.value.trim() },
        token: getToken(),
      });
      onSaved(updated);
    } catch (err) {
      if (err.status === 401) return onUnauthorized(err.message);
      showError(err.fields?.text || err.fields?.rating || err.message);
      save.disabled = false;
      save.textContent = 'Зберегти зміни';
    }
  });

  form.append(ratingLabel, rating, textLabel, text, error, note, buttons);
  return form;
}

/**
 * Кнопки під відгуком.
 * @param {object} review — відгук з /api/me/reviews
 * @param {{ onSaved: (review: object) => void, onRemoved: () => void, onUnauthorized: (message: string) => void }} hooks
 */
export function reviewActions(review, { onSaved, onRemoved, onUnauthorized }) {
  const box = el('div', 'mt-3');
  const row = el('div', 'flex flex-wrap items-center gap-2');
  const status = el('p', 'mt-2 text-sm text-red-700 empty:hidden dark:text-red-300');
  status.setAttribute('role', 'alert');

  if (review.status !== 'published') {
    const edit = el('button', 'btn-ghost btn-sm', 'Змінити');
    edit.type = 'button';
    edit.addEventListener('click', () => {
      const form = editForm(review, {
        onSaved,
        onUnauthorized,
        onCancel: () => {
          form.remove();
          row.hidden = false;
          edit.focus();
        },
      });
      row.hidden = true;
      box.append(form);
      form.querySelector('textarea').focus();
    });
    row.append(edit);
  }

  row.append(
    deleteButton(async (button) => {
      button.disabled = true;
      status.textContent = '';
      try {
        await api(`/me/reviews/${review.id}`, { method: 'DELETE', token: getToken() });
        onRemoved();
      } catch (err) {
        if (err.status === 401) return onUnauthorized(err.message);
        button.disabled = false;
        status.textContent = err.message;
      }
    }),
  );
  if (review.status === 'published') row.append(el('span', 'text-xs text-muted', 'Опублікований відгук можна лише видалити.'));

  box.append(row, status);
  return box;
}
