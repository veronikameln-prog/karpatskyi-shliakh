// «Забули пароль?» на сторінці акаунта.
// account.html#forgot — форма email: сервер завжди відповідає однаково (не видає, чи є такий акаунт)
// і, якщо акаунт є, надсилає лист із посиланням account.html#reset=<токен> (діє годину, один раз).
// account.html#reset=<токен> — форма нового пароля; після успіху людина одразу в акаунті,
// а токен прибирається з адреси (history.replaceState), щоб не лишитися в історії браузера.
import { api } from './api.js';
import { validateField } from './form.js';
import { saveSession } from './session.js';
import { track } from './analytics.js';

const $ = (id) => document.getElementById(id);
const PASSWORD_MIN = 8;
const OK_CLASSES = ['text-emerald-700', 'dark:text-emerald-300'];
const ERROR_CLASSES = ['text-red-700', 'dark:text-red-300'];

/** Токен з адреси account.html#reset=<токен> або null */
export function resetTokenFromHash(hash = location.hash) {
  const match = /^#reset=([\w-]+)$/.exec(hash);
  return match ? match[1] : null;
}

function checkNewPassword(value) {
  if (!value) return 'Придумай пароль.';
  if (value.length < PASSWORD_MIN) return `Пароль — щонайменше ${PASSWORD_MIN} символів.`;
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) return 'Додай у пароль хоча б одну літеру й одну цифру.';
  return '';
}

function showError(id, message) {
  const input = $(id);
  $(`${id}-error`).textContent = message;
  if (message) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

function setStatus(el, message, ok = false) {
  el.classList.remove(...OK_CLASSES, ...ERROR_CLASSES);
  el.classList.add(...(ok ? OK_CLASSES : ERROR_CLASSES));
  el.textContent = message;
}

/** Прибирає #reset=…/#forgot з адреси, не перезавантажуючи сторінку */
const clearHash = () => history.replaceState(null, '', location.pathname + location.search);

/**
 * @param {{ showGuest: () => void, showAuth: () => void, onSignedIn: (user: object) => void }} deps
 *   showGuest — показати блок гостя (навіть якщо на пристрої вже є вхід), showAuth — вкладки «Вхід / Реєстрація»,
 *   onSignedIn — показати профіль після успішної зміни пароля
 */
export function initPasswordReset({ showGuest, showAuth, onSignedIn }) {
  const forgotForm = $('forgot-form');
  const resetForm = $('reset-form');
  let token = null;

  function show(panel) {
    showGuest();
    $('auth-panels').hidden = panel !== 'auth';
    forgotForm.hidden = panel !== 'forgot';
    resetForm.hidden = panel !== 'reset';
    if (panel === 'auth') showAuth();
    else $(`${panel}-title`).focus();
  }

  /** Що показати за адресою: #forgot, #reset=<токен> чи звичайний вхід */
  function route() {
    const fromHash = resetTokenFromHash();
    if (fromHash) {
      token = fromHash;
      $('reset-status').textContent = '';
      $('reset-again').hidden = true;
      show('reset');
      return true;
    }
    if (location.hash === '#forgot') {
      if (!$('f-email').value) $('f-email').value = $('l-email').value.trim();
      $('forgot-status').textContent = '';
      show('forgot');
      return true;
    }
    if (!forgotForm.hidden || !resetForm.hidden) show('auth');
    return false;
  }

  // Посилання «Повернутися до входу» ведуть на #login — прибираємо хеш, щоб у адресі не лишалося зайвого
  document.querySelectorAll('[data-back-to-login]').forEach((link) =>
    link.addEventListener('click', (event) => {
      event.preventDefault();
      clearHash();
      show('auth');
      $('l-email').focus();
    }),
  );
  window.addEventListener('hashchange', route);

  // ---------- Лист із посиланням ----------

  forgotForm.addEventListener('input', () => {
    if ($('f-email-error').textContent) showError('f-email', validateField('email', $('f-email').value));
  });

  forgotForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = $('forgot-status');
    status.textContent = '';
    const problem = validateField('email', $('f-email').value);
    showError('f-email', problem);
    if (problem) return $('f-email').focus();

    const submit = forgotForm.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Надсилаємо…';
    try {
      const { message } = await api('/auth/password-reset', { method: 'POST', body: { email: $('f-email').value.trim() } });
      setStatus(status, message, true);
      track('password_reset_request');
    } catch (error) {
      if (error.fields?.email) showError('f-email', error.fields.email);
      setStatus(status, error.fields ? 'Перевір поля форми.' : error.message);
    } finally {
      submit.disabled = false;
      submit.textContent = 'Надіслати посилання';
    }
  });

  // ---------- Новий пароль за посиланням ----------

  resetForm.addEventListener('input', () => {
    if ($('n-newPassword-error').textContent) showError('n-newPassword', checkNewPassword($('n-newPassword').value));
  });

  resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = $('reset-status');
    status.textContent = '';
    $('reset-again').hidden = true;
    const problem = checkNewPassword($('n-newPassword').value);
    showError('n-newPassword', problem);
    if (problem) return $('n-newPassword').focus();

    const submit = resetForm.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'Зберігаємо…';
    try {
      const session = await api('/auth/password-reset/confirm', { method: 'POST', body: { token, newPassword: $('n-newPassword').value } });
      token = null;
      clearHash();
      saveSession(session);
      resetForm.reset();
      show('auth');
      track('password_reset');
      onSignedIn(session.user);
    } catch (error) {
      if (error.fields?.newPassword) showError('n-newPassword', error.fields.newPassword);
      setStatus(status, error.fields ? 'Перевір поля форми.' : error.message);
      // Посилання недійсне чи застаріле — пропонуємо одразу попросити новий лист
      if (error.code === 'INVALID_RESET_TOKEN') $('reset-again').hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Зберегти пароль і увійти';
    }
  });

  return { route };
}
