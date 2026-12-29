// Горизонтальна стрічка карток на телефоні (клас .m-rail у CSS): крапки під стрічкою показують, яка картка зараз,
// і перемикають на потрібну. На планшеті й десктопі стрічки немає (звичайна сітка), тому крапки сховані.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initRail(list) {
  if (!list) return;
  const dots = list.nextElementSibling?.classList.contains('rail-dots') ? list.nextElementSibling : document.createElement('div');
  if (!dots.isConnected) {
    dots.className = 'rail-dots';
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', 'Перемикання карток');
    list.after(dots);
  }

  const items = () => [...list.children];
  const offsetOf = (item) => item.offsetLeft - (list.firstElementChild?.offsetLeft ?? 0);

  // Яка картка зараз перша на екрані (остання — коли стрічку догорнуто до кінця)
  function current() {
    const all = items();
    if (list.scrollLeft >= list.scrollWidth - list.clientWidth - 2) return all.length - 1;
    let best = 0;
    all.forEach((item, i) => {
      if (Math.abs(offsetOf(item) - list.scrollLeft) < Math.abs(offsetOf(all[best]) - list.scrollLeft)) best = i;
    });
    return best;
  }

  function goTo(index) {
    const item = items()[index];
    if (item) list.scrollTo({ left: offsetOf(item), behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function renderDots() {
    const count = items().length;
    dots.hidden = count < 2;
    dots.replaceChildren(
      ...items().map((_, i) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'rail-dot';
        dot.setAttribute('aria-label', `Картка ${i + 1} з ${count}`);
        dot.addEventListener('click', () => goTo(i));
        return dot;
      }),
    );
    markDot();
  }

  function markDot() {
    const active = current();
    [...dots.children].forEach((dot, i) => dot.setAttribute('aria-current', String(i === active)));
  }

  let frame = 0;
  list.addEventListener('scroll', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(markDot);
  }, { passive: true });

  // Картки підвантажились або змінились (популярні маршрути приходять з data.json) — оновлюємо крапки
  new MutationObserver(renderDots).observe(list, { childList: true });
  renderDots();
}
