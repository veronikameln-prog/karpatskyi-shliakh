// Вхід користувача: токен і короткі дані профілю в localStorage, щоб не входити щоразу (токен живе 30 днів).
// Справжню перевірку робить сервер: якщо токен прострочений чи підроблений, /api/auth/me відповість 401,
// і сторінка акаунта просто попросить увійти знову.

const TOKEN_KEY = 'ks-user-token';
const USER_KEY = 'ks-user';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Сховище недоступне (приватний режим) — вхід протримається до перезавантаження сторінки
  }
}

let memoryToken = null;

export const getToken = () => read(TOKEN_KEY) ?? memoryToken;

/** Збережений профіль: { id, name, email } або null */
export function getUser() {
  try {
    return JSON.parse(read(USER_KEY) || 'null');
  } catch {
    return null;
  }
}

export function saveSession({ token, user }) {
  memoryToken = token;
  write(TOKEN_KEY, token);
  write(USER_KEY, JSON.stringify({ id: user.id, name: user.name, email: user.email }));
  updateAccountLinks();
}

export function updateUser(user) {
  write(USER_KEY, JSON.stringify({ id: user.id, name: user.name, email: user.email }));
  updateAccountLinks();
}

export function clearSession() {
  memoryToken = null;
  write(TOKEN_KEY, null);
  write(USER_KEY, null);
  updateAccountLinks();
}

/** Шапка: «Увійти» для гостя, ім'я — для того, хто увійшов */
export function updateAccountLinks() {
  const user = getToken() ? getUser() : null;
  document.querySelectorAll('[data-account-link]').forEach((link) => {
    const label = link.querySelector('[data-account-label]');
    const firstName = user?.name.split(' ')[0];
    if (label) label.textContent = firstName || 'Увійти';
    link.setAttribute('aria-label', user ? `Мій акаунт: ${user.name}` : 'Увійти або зареєструватися');
  });
}
