// Форма зворотного зв'язку: перевірка через регулярні вирази (RegEx) і маска телефону.
// Після перевірки звернення надсилається на POST /api/contact (API karpatskyi-shliakh-api). Сервер перевіряє ті самі поля
// тими самими RegEx і повертає помилки по полях, якщо браузерну перевірку обійшли.

import { track } from './analytics.js';
import { api, newIdempotencyKey } from './api.js';

export const PATTERNS = {
  // Літера на початку, далі літери (укр/лат), пробіл, апостроф, дефіс; загалом 2–50 символів
  name: /^[A-Za-zА-ЩЬЮЯҐЄІЇа-щьюяґєії][A-Za-zА-ЩЬЮЯҐЄІЇа-щьюяґєії'ʼ’ -]{1,49}$/,
  // Частина до @, домен і зона з 2+ латинських літер
  email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/,
  // Український номер: +380 і ще 9 цифр (пробіли маска додає лише для зручності)
  phone: /^\+380\d{9}$/,
};

const MESSAGE = { min: 10, max: 1000 };

/** Маска: будь-яке введення → «+380 67 123 45 67» */
export function formatPhone(raw) {
  let digits = String(raw).replace(/\D/g, '');
  // Порожньо або стерто сам код країни («+38») — поле очищається
  if (!digits || (String(raw).trim().startsWith('+') && ['3', '38'].includes(digits))) return '';
  // Код країни може стояти двічі: поле саме підставляє +380, а людина вводить номер повністю чи з нуля
  digits = digits.replace(/^(?:(?:380)+|80)/, '').replace(/^0+/, '').slice(0, 9);

  const parts = [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 7), digits.slice(7, 9)].filter(Boolean);
  return ['+380', ...parts].join(' ');
}

/** Підключає маску до поля: код країни підставляється сам, курсор лишається біля цифри, яку виправляють */
export function initPhoneMask(input) {
  input.addEventListener('focus', () => {
    if (!input.value) input.value = '+380 ';
  });
  input.addEventListener('input', () => {
    let digitsAfter = input.value.slice(input.selectionEnd).replace(/\D/g, '').length;
    input.value = formatPhone(input.value);
    let caret = input.value.length;
    while (digitsAfter > 0 && caret > 0) if (/\d/.test(input.value[--caret])) digitsAfter -= 1;
    input.setSelectionRange(caret, caret);
  });
  input.addEventListener('blur', () => {
    if (input.value.trim() === '+380') input.value = '';
  });
}

/** Перевірка одного поля. Повертає текст помилки або ''. */
export function validateField(name, value) {
  const text = typeof value === 'string' ? value.trim() : value;
  switch (name) {
    case 'name':
      if (!text) return 'Як до тебе звертатися?';
      if (text.length < 2) return 'Ім\'я — щонайменше 2 літери.';
      if (!PATTERNS.name.test(text)) return 'Тільки літери, пробіл, апостроф або дефіс.';
      return '';
    case 'email':
      if (!text) return 'Вкажи email, щоб ми могли відповісти.';
      if (!PATTERNS.email.test(text)) return 'Перевір email: він має виглядати як name@example.com.';
      return '';
    case 'phone': {
      const compact = text.replace(/\s/g, '');
      if (!compact) return 'Вкажи номер телефону.';
      if (!PATTERNS.phone.test(compact)) return 'Номер має бути у форматі +380 XX XXX XX XX.';
      return '';
    }
    case 'message':
      if (!text) return 'Напиши, з чим допомогти.';
      if (text.length < MESSAGE.min) return `Трохи детальніше — щонайменше ${MESSAGE.min} символів.`;
      if (text.length > MESSAGE.max) return `Занадто довго — максимум ${MESSAGE.max} символів.`;
      return '';
    case 'consent':
      return value ? '' : 'Потрібна згода на обробку повідомлення.';
    default:
      return '';
  }
}

// ---------- Інтерфейс ----------
// (перевірка typeof document дозволяє тестувати функції вище в Node.js)
const form = typeof document !== 'undefined' ? document.getElementById('contact-form') : null;

if (form) {
  const success = document.getElementById('contact-success');
  const successText = success?.querySelector('[data-success-text]');
  const FIELDS = ['name', 'email', 'phone', 'message', 'consent'];
  const touched = new Set();
  const submit = form.querySelector('[type="submit"]');
  const formError = document.getElementById('contact-form-error');
  // Один ключ на одне звернення: повторне натискання після обриву мережі не створить дубль
  let idempotencyKey = null;
  let sending = false;

  const valueOf = (name) => {
    const input = form.elements[name];
    return input.type === 'checkbox' ? input.checked : input.value;
  };

  const showError = (name, message) => {
    const input = form.elements[name];
    document.getElementById(`c-${name}-error`).textContent = message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  const check = (name) => {
    const message = validateField(name, valueOf(name));
    showError(name, message);
    return !message;
  };

  // Маска телефону під час введення
  initPhoneMask(form.elements.phone);

  // Лічильник символів повідомлення
  const message = form.elements.message;
  const counter = document.getElementById('c-message-count');
  const updateCounter = () => {
    if (counter) counter.textContent = `${message.value.trim().length} / ${MESSAGE.max}`;
  };
  message.addEventListener('input', updateCounter);

  // Помилку показуємо після того, як людина вийшла з поля, а прибираємо — щойно поле стало правильним
  FIELDS.forEach((name) => {
    const input = form.elements[name];
    input.addEventListener('blur', () => {
      touched.add(name);
      check(name);
    });
    input.addEventListener(input.type === 'checkbox' ? 'change' : 'input', () => {
      if (touched.has(name)) check(name);
    });
  });

  // Будь-яка зміна полів — це вже інше звернення, тож і ключ потрібен новий
  form.addEventListener('input', () => {
    idempotencyKey = null;
  });

  const setSending = (on) => {
    sending = on;
    submit.disabled = on;
    submit.setAttribute('aria-busy', String(on));
    submit.textContent = on ? 'Надсилаємо…' : 'Надіслати';
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    if (formError) formError.textContent = '';
    const results = FIELDS.map((name) => {
      touched.add(name);
      return check(name);
    });

    if (results.includes(false)) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    idempotencyKey ??= newIdempotencyKey();
    setSending(true);
    try {
      await api('/contact', {
        method: 'POST',
        idempotencyKey,
        body: {
          name: valueOf('name').trim(),
          email: valueOf('email').trim(),
          phone: valueOf('phone'),
          message: valueOf('message').trim(),
          consent: valueOf('consent'),
          website: form.elements.website?.value ?? '', // поле-пастка для ботів
        },
      });
    } catch (error) {
      if (error.fields) {
        Object.entries(error.fields).forEach(([name, message]) => FIELDS.includes(name) && showError(name, message));
        form.querySelector('[aria-invalid="true"]')?.focus();
      }
      if (formError) formError.textContent = error.fields ? 'Сервер знайшов помилки в полях — виправ їх, будь ласка.' : error.message;
      track('contact_form_error', { code: error.code });
      return;
    } finally {
      setSending(false);
    }

    // Ім'я виводимо лише через textContent — без ризику вставити HTML
    const name = form.elements.name.value.trim();
    if (successText) successText.textContent = `${name}, повідомлення отримано. Відповімо протягом доби.`;

    form.reset();
    idempotencyKey = null;
    touched.clear();
    FIELDS.forEach((n) => showError(n, ''));
    updateCounter();
    success?.showModal();
    track('contact_form_sent'); // лише сам факт, без даних із форми
  });

  success?.addEventListener('click', (event) => {
    if (event.target === success) success.close();
  });
}
