// Мобільне меню: кнопка-«бургер» відкриває навігацію на вузьких екранах.

export function initMenu() {
  const toggle = document.querySelector('[data-menu-toggle]');
  const menu = document.getElementById('mobile-menu');
  if (!toggle || !menu) return;

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Закрити меню' : 'Відкрити меню');
    menu.hidden = !open;
    document.body.classList.toggle('overflow-hidden', open);
    // Сторінка під меню не отримує фокусу: Tab ходить лише шапкою й меню
    document.querySelectorAll('main, body > footer').forEach((part) => { part.inert = open; });
  };

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });

  // Закрити клавішею Escape або після переходу за посиланням
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !e.target.closest('header')) setOpen(false);
  });
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));

  // Якщо вікно розширили до десктопа (xl — там кнопки меню вже немає) — меню закривається
  window.matchMedia('(min-width: 1280px)').addEventListener('change', (e) => {
    if (e.matches) setOpen(false);
  });
}
