// Згода на Google Analytics. Лічильник (window.loadAnalytics у <head>) вмикається лише після «Дозволити».
// Поки людина не вибрала — унизу банер; змінити рішення можна на privacy.html (кнопки data-analytics).
const KEY = 'ks-analytics';

function saved() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Cookie лічильника (_ga, _ga_…) могли лишитися з часу, коли згоди не питали */
function clearAnalyticsCookies() {
  document.cookie.split('; ').map((c) => c.split('=')[0]).filter((name) => name.startsWith('_ga')).forEach((name) => {
    document.cookie = `${name}=; Max-Age=0; path=/`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=${location.hostname}`;
  });
}

function showStatus() {
  const status = document.getElementById('analytics-status');
  if (status) status.textContent = saved() === 'yes' ? 'Зараз аналітику дозволено.' : 'Зараз аналітику вимкнено.';
}

function showBanner() {
  const banner = document.createElement('section');
  banner.className = 'consent card no-print';
  banner.setAttribute('aria-label', 'Згода на аналітику');
  banner.innerHTML = `
    <p class="text-sm">Дозволиш Google Analytics рахувати відвідування? Без згоди вона не вмикається.
      <a href="privacy.html" class="font-medium underline underline-offset-2 hover:no-underline">Докладніше</a></p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="btn-ghost btn-sm" data-analytics="yes">Дозволити</button>
      <button type="button" class="btn-ghost btn-sm" data-analytics="no">Не дозволяти</button>
    </div>`;
  document.body.append(banner);
}

export function initConsent() {
  showStatus();
  const choice = saved();
  if (choice !== 'yes') clearAnalyticsCookies();
  // Без лічильника (локальний перегляд, порожній GA_ID) питати нема про що
  if (!choice && typeof window.loadAnalytics === 'function') showBanner();

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-analytics]');
    if (!button) return;
    const next = button.dataset.analytics;
    const before = saved();
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // без localStorage вибір діє лише до закриття сторінки
    }
    document.querySelector('.consent')?.remove();
    showStatus();
    if (next === 'yes') window.loadAnalytics?.();
    else {
      clearAnalyticsCookies();
      if (before === 'yes') location.reload(); // уже запущений лічильник зупиняє лише нове завантаження
    }
  });
}
