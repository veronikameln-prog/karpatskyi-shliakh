// Тема «день / ніч у горах».
// Початковий клас .dark ставить маленький inline-скрипт у <head> (щоб не було «спалаху»),
// а тут — лише перемикач і збереження вибору в localStorage.

export const THEME_KEY = 'ks-theme';

function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // localStorage може бути недоступний (приватний режим) — тема просто не запам'ятається
  }
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    // Підпис кнопки сталий («Нічна тема»), а стан передає aria-pressed
    btn.setAttribute('aria-pressed', String(isDark));
    btn.title = isDark ? 'Увімкнути день' : 'Увімкнути ніч';
  });

  // Колір рядка браузера на телефоні
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#131A11' : '#F3F5F1');
}

/** На папері завжди світла тема: темні картки з'їдають чорнило, а текст на них не прочитати */
function printInLight() {
  const root = document.documentElement;
  let wasDark = false;
  window.addEventListener('beforeprint', () => {
    wasDark = root.classList.contains('dark');
    root.classList.remove('dark');
  });
  window.addEventListener('afterprint', () => root.classList.toggle('dark', wasDark));
}

export function initTheme() {
  printInLight();
  const current = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  applyTheme(current);

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
      applyTheme(next);
      saveTheme(next);
    });
  });
}
