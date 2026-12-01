// Налаштування акаунта: зміна імені (PATCH /api/me/profile), пароля (POST /api/me/password)
// і видалення акаунта (DELETE /api/me). Поля перевіряються тими самими правилами, що й на сервері;
// помилки сервера показуються біля відповідних полів.
import { api } from './api.js';
import { validateField } from './form.js';
import { getToken, getUser, saveSession, updateUser } from './session.js';
import { track } from './analytics.js';

const $ = (id) => document.getElementById(id);
const PASSWORD_MIN = 8;

function checkNewPassword(value) {
  if (!value) return 'Придумай пароль.';
  if (value.length < PASSWORD_MIN) return `Пароль — щонайменше ${PASSWORD_MIN} символів.`;
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Додай у пароль хоча б одну літеру й одну цифру.';
  return '';
}
const checkCurrentPassword = (value) => (value ? '' : 'Введи поточний пароль.');

const RULES = {
  name: (value) => validateField('name', value),
  currentPassword: checkCurrentPassword,
  newPassword: checkNewPassword,
  password: checkCurrentPassword,
};

function showError(name, message) {
  const input = $(`s-${name}`);
  $(`s-${name}-error`).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

/**
 * Спільне для трьох форм: перевірка, запит, помилки біля полів, стан кнопки.
 * onUnauthorized — вхід більше не дійсний (сторінка повертає форму входу).
 */
function bind(form, { fields, request, statusId, busyText, onSuccess, onUnauthorized }) {
  const submit = form.querySelector('[type="submit"]');
  const status = $(statusId);
  const idleText = submit.textContent;

  form.addEventListener('input', (event) => {
    const { name } = event.target;
    if (fields.includes(name) && $(`s-${name}-error`).textContent) showError(name, RULES[name](event.target.value));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    const problems = fields.map((name) => {
      const message = RULES[name](form.elements[name].value);
      showError(name, message);
      return message;
    });
    if (problems.some(Boolean)) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    const body = Object.fromEntries(fields.map((name) => [name, name === 'name' ? form.elements[name].value.trim() : form.elements[name].value]));

    submit.disabled = true;
    submit.textContent = busyText;
    try {
      onSuccess(await request(body));
    } catch (error) {
      if (error.status === 401) return onUnauthorized(error.message);
      if (error.fields) {
        Object.entries(error.fields).forEach(([name, message]) => fields.includes(name) && showError(name, message));
        form.querySelector('[aria-invalid="true"]')?.focus();
      }
      status.textContent = error.fields ? '' : error.message;
    } finally {
      submit.disabled = false;
      submit.textContent = idleText;
    }
  });
}

/**
 * @param {{ onUserChange: (user: object) => void, onSignedOut: (message?: string) => void }} hooks
 */
export function initSettings({ onUserChange, onSignedOut }) {
  const nameForm = $('name-form');
  const passwordForm = $('password-form');
  const deleteForm = $('delete-form');

  bind(nameForm, {
    fields: ['name'],
    statusId: 'name-status',
    busyText: 'Зберігаємо…',
    request: (body) => api('/me/profile', { method: 'PATCH', body, token: getToken() }),
    onSuccess: ({ user }) => {
      updateUser(user);
      onUserChange(user);
      $('name-status').textContent = 'Ім\'я збережено.';
    },
    onUnauthorized: onSignedOut,
  });

  bind(passwordForm, {
    fields: ['currentPassword', 'newPassword'],
    statusId: 'password-status',
    busyText: 'Змінюємо…',
    request: (body) => api('/me/password', { method: 'POST', body, token: getToken() }),
    onSuccess: (session) => {
      // Сервер видав новий токен — старий (і на інших пристроях) більше не діє
      saveSession(session);
      passwordForm.reset();
      $('password-status').textContent = 'Пароль змінено. На інших пристроях доведеться увійти знову.';
      track('password_changed');
    },
    onUnauthorized: onSignedOut,
  });

  bind(deleteForm, {
    fields: ['password'],
    statusId: 'delete-status',
    busyText: 'Видаляємо…',
    request: (body) => api('/me', { method: 'DELETE', body, token: getToken() }),
    onSuccess: () => {
      deleteForm.reset();
      deleteForm.closest('details').open = false;
      track('account_deleted');
      onSignedOut('Акаунт видалено. Дякуємо, що були з нами!');
    },
    onUnauthorized: onSignedOut,
  });
}

/** Підставити поточне ім'я у форму (після входу чи оновлення профілю) */
export function fillSettings() {
  const user = getUser();
  if (user) $('s-name').value = user.name;
}
