// Сторінка «Мій акаунт»: вхід, реєстрація, профіль і вихід.
// Ім'я та email перевіряються тими самими правилами, що й форма «Напиши нам» (validateField),
// пароль — тими самими, що на сервері. Помилки сервера показуються біля відповідних полів.
import { api } from './api.js';
import { validateField } from './form.js';
import { clearSession, getToken, getUser, saveSession, updateUser } from './session.js';
import { track } from './analytics.js';
import { lang } from './i18n.js';

const $ = (id) => document.getElementById(id);
const DATE = new Intl.DateTimeFormat({ uk: 'uk-UA', en: 'en-GB', pl: 'pl-PL' }[lang], { day: 'numeric', month: 'long', year: 'numeric' });
const PASSWORD_MIN = 8;

function validatePassword(value, isNew) {
  if (!value) return isNew ? 'Придумай пароль.' : 'Введи пароль.';
  if (!isNew) return '';
  if (value.length < PASSWORD_MIN) return `Пароль — щонайменше ${PASSWORD_MIN} символів.`;
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Додай у пароль хоча б одну літеру й одну цифру.';
  return '';
}

function showError(prefix, name, message) {
  const input = $(`${prefix}-${name}`);
  $(`${prefix}-${name}-error`).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

// ---------- Вкладки «Вхід» / «Реєстрація» ----------

function selectTab(name) {
  const login = name === 'login';
  $('login-form').hidden = !login;
  $('register-form').hidden = login;
  for (const [id, active] of [['tab-login', login], ['tab-register', !login]]) {
    $(id).setAttribute('aria-selected', String(active));
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
}
$('tab-login').addEventListener('click', () => selectTab('login'));
$('tab-register').addEventListener('click', () => selectTab('register'));

// ---------- Показ профілю ----------

function showUser(user) {
  $('account-guest').hidden = true;
  $('account-user').hidden = false;
  $('account-name').textContent = user.name;
  $('account-email').textContent = user.email;
  $('account-since').hidden = !user.createdAt;
  if (user.createdAt) $('account-date').textContent = DATE.format(new Date(user.createdAt));
}

function showGuest() {
  $('account-user').hidden = true;
  $('account-guest').hidden = false;
}

// ---------- Відправка форм ----------

/**
 * Спільна логіка обох форм: перевірка полів у браузері, запит, помилки сервера біля полів.
 * fields — [ім'я поля, функція перевірки]
 */
function handleForm(form, { prefix, fields, path, submitText, busyText, statusId, onSuccess }) {
  const submit = form.querySelector('[type="submit"]');
  const status = $(statusId);

  form.addEventListener('input', (event) => {
    const field = fields.find(([name]) => name === event.target.name);
    if (field && $(`${prefix}-${field[0]}-error`).textContent) showError(prefix, field[0], field[1](event.target.value));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    status.className = 'mt-3 text-center text-sm font-medium empty:hidden';
    const problems = fields.map(([name, check]) => {
      const message = check(form.elements[name].value);
      showError(prefix, name, message);
      return message;
    });
    if (problems.some(Boolean)) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    const body = Object.fromEntries(fields.map(([name]) => [name, name === 'password' ? form.elements[name].value : form.elements[name].value.trim()]));
    if (form.elements.website) body.website = form.elements.website.value;

    submit.disabled = true;
    submit.textContent = busyText;
    try {
      const session = await api(path, { method: 'POST', body });
      saveSession(session);
      form.reset();
      onSuccess(session.user);
    } catch (error) {
      if (error.fields) Object.entries(error.fields).forEach(([name, message]) => fields.some(([f]) => f === name) && showError(prefix, name, message));
      status.classList.add('text-red-700', 'dark:text-red-300');
      status.textContent = error.fields ? 'Перевір поля форми.' : error.message;
    } finally {
      submit.disabled = false;
      submit.textContent = submitText;
    }
  });
}

handleForm($('login-form'), {
  prefix: 'l',
  fields: [
    ['email', (value) => validateField('email', value)],
    ['password', (value) => validatePassword(value, false)],
  ],
  path: '/auth/login',
  submitText: 'Увійти',
  busyText: 'Входимо…',
  statusId: 'login-status',
  onSuccess: (user) => {
    track('login');
    showUser(user);
  },
});

handleForm($('register-form'), {
  prefix: 'r',
  fields: [
    ['name', (value) => validateField('name', value)],
    ['email', (value) => validateField('email', value)],
    ['password', (value) => validatePassword(value, true)],
  ],
  path: '/auth/register',
  submitText: 'Створити акаунт',
  busyText: 'Створюємо…',
  statusId: 'register-status',
  onSuccess: (user) => {
    track('sign_up');
    showUser(user);
  },
});

$('logout').addEventListener('click', () => {
  clearSession();
  showGuest();
  selectTab('login');
});

// ---------- Старт: є збережений вхід? ----------

if (location.hash === '#register') selectTab('register');

const token = getToken();
if (token) {
  // Одразу показуємо збережене ім'я, а сервер тим часом перевіряє, чи вхід ще дійсний
  const cached = getUser();
  if (cached) showUser(cached);
  api('/auth/me', { token })
    .then(({ user }) => {
      updateUser(user);
      showUser(user);
    })
    .catch((error) => {
      // Прострочений чи недійсний токен — просимо увійти; мережеві збої не викидають людину з акаунта
      if (error.status === 401) {
        clearSession();
        showGuest();
        $('login-status').textContent = error.message;
      }
    });
}
