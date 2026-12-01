// Заявка на похід із конструктора: діалог з формою → POST /api/trips/requests.
// Поля перевіряються тими самими правилами, що й «Напиши нам» (validateField), сервер перевіряє ще раз.
// Якщо людина увійшла в акаунт, ім'я та email підставляються з профілю, а заявка прив'язується до акаунта.
import { api, newIdempotencyKey } from './api.js';
import { formatPhone, validateField } from './form.js';
import { getToken, getUser } from './session.js';
import { track } from './analytics.js';

const COMMENT_MAX = 1000;
const dialog = document.getElementById('request-dialog');
const form = document.getElementById('request-form');
const done = document.getElementById('request-done');
const errorBox = document.getElementById('request-error');
const submit = form.querySelector('[type="submit"]');
const FIELDS = ['name', 'email', 'phone', 'comment', 'consent'];

let trip = null; // параметри походу, для якого відкрито діалог
let key = null; // одна заявка — один ключ: подвійне натискання не створить дубль

function check(name) {
  const input = form.elements[name];
  if (name === 'consent') return validateField('consent', input.checked);
  if (name === 'phone') return input.value.trim() ? validateField('phone', input.value) : '';
  if (name === 'comment') return input.value.length > COMMENT_MAX ? `Занадто довго — максимум ${COMMENT_MAX} символів.` : '';
  return validateField(name, input.value);
}

function showError(name, message) {
  const input = form.elements[name];
  document.getElementById(`q-${name}-error`).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

/** Відкрити діалог для поточного розрахунку. summary — короткий опис походу для заголовка. */
export function openTripRequest(values, summary) {
  trip = values;
  key = newIdempotencyKey();
  document.getElementById('request-summary').textContent = summary;
  form.hidden = false;
  done.hidden = true;
  errorBox.textContent = '';
  FIELDS.forEach((name) => showError(name, ''));

  // Хто увійшов — не вводить ім'я та email вдруге (але може змінити)
  const user = getToken() ? getUser() : null;
  if (user) {
    if (!form.elements.name.value) form.elements.name.value = user.name;
    if (!form.elements.email.value) form.elements.email.value = user.email;
  }
  dialog.showModal();
  const firstEmpty = ['name', 'email'].map((name) => form.elements[name]).find((input) => !input.value);
  (firstEmpty ?? form.elements.phone).focus();
  track('trip_request_open');
}

// Маска телефону, як у формі «Напиши нам»
const phone = form.elements.phone;
phone.addEventListener('focus', () => {
  if (!phone.value) phone.value = '+380 ';
});
phone.addEventListener('input', () => {
  phone.value = formatPhone(phone.value);
});
phone.addEventListener('blur', () => {
  if (phone.value.trim() === '+380') phone.value = '';
});

// Помилку поля прибираємо, щойно людина її виправила
form.addEventListener('input', (event) => {
  const { name } = event.target;
  if (FIELDS.includes(name) && document.getElementById(`q-${name}-error`).textContent) showError(name, check(name));
});
form.addEventListener('change', (event) => {
  if (event.target.name === 'consent') showError('consent', check('consent'));
});

dialog.querySelectorAll('[data-request-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
// Клік по затемненню навколо діалогу теж закриває його
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBox.textContent = '';
  const problems = FIELDS.map((name) => {
    const message = check(name);
    showError(name, message);
    return message;
  });
  if (problems.some(Boolean)) {
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  const value = (name) => form.elements[name].value.trim();
  const body = {
    ...trip,
    name: value('name'),
    email: value('email'),
    phone: value('phone'),
    comment: value('comment'),
    consent: form.elements.consent.checked,
    website: form.elements.website.value,
  };

  submit.disabled = true;
  submit.textContent = 'Надсилаємо…';
  try {
    // Токен необов'язковий: недійсний сервер просто ігнорує, і заявка йде як від гостя
    const result = await api('/trips/requests', { method: 'POST', body, idempotencyKey: key, token: getToken() ?? undefined });
    document.getElementById('request-done-text').textContent = result.message;
    form.reset();
    form.hidden = true;
    done.hidden = false;
    done.querySelector('[data-request-close]').focus();
    track('trip_request_sent', { days: trip.days, people: trip.people });
  } catch (error) {
    if (error.fields) {
      Object.entries(error.fields).forEach(([name, message]) => FIELDS.includes(name) && showError(name, message));
      form.querySelector('[aria-invalid="true"]')?.focus();
    }
    errorBox.textContent = error.fields ? 'Перевір поля форми.' : error.message;
  } finally {
    submit.disabled = false;
    submit.textContent = 'Надіслати заявку';
  }
});
