// Поле «Назва походу»: у конструкторі (перед «Зберегти в акаунт») і в «Моїх походах» (перейменування).
// Правила — ті самі, що в API (src/schemas/trip.ts): до 80 символів, без керівних символів; порожня — без назви.
import { el } from './data.js';

export const TRIP_TITLE_MAX = 80;
let fieldCount = 0;

export function checkTripTitle(value) {
  const title = value.trim();
  if (title.length > TRIP_TITLE_MAX) return `Назва — не довше ${TRIP_TITLE_MAX} символів.`;
  if (/\p{Cc}/u.test(title)) return 'Назва містить недопустимі символи.';
  return '';
}

/**
 * Підпис, поле й місце для помилки під ним.
 * @param {{ label: string, value?: string, hint?: string }} options
 */
export function tripTitleField({ label, value = '', hint = '' }) {
  fieldCount += 1;
  const ids = { input: `trip-title-${fieldCount}`, error: `trip-title-${fieldCount}-error`, hint: `trip-title-${fieldCount}-hint` };
  const labelEl = el('label', 'field-label', label);
  labelEl.htmlFor = ids.input;
  const input = el('input', 'field py-2 text-sm');
  input.id = ids.input;
  input.name = 'title';
  input.type = 'text';
  input.maxLength = TRIP_TITLE_MAX;
  input.autocomplete = 'off';
  input.placeholder = 'Наприклад: Чорногора з друзями';
  input.value = value;
  const hintEl = hint ? el('p', 'mt-1 text-xs text-muted', hint) : null;
  if (hintEl) hintEl.id = ids.hint;
  const error = el('p', 'field-error');
  error.id = ids.error;
  error.setAttribute('aria-live', 'polite');
  input.setAttribute('aria-describedby', hint ? `${ids.hint} ${ids.error}` : ids.error);

  const showError = (message) => {
    error.textContent = message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('input', () => error.textContent && showError(checkTripTitle(input.value)));

  const nodes = [labelEl, input, ...(hintEl ? [hintEl] : []), error];
  return { nodes, input, showError };
}
