// Поворот телефона чи зміна висоти вікна: секція, крізь яку гортають (підйом, карта регіонів), змінює висоту,
// а браузер лишає ті самі пікселі прокрутки. Повертаємо людину на ту саму частку секції, а не в сусідній розділ.
export function keepPlace(section) {
  let height = section.offsetHeight;
  let share = -1;
  window.addEventListener('scroll', () => {
    const box = section.getBoundingClientRect();
    if (Math.abs(box.height - height) < 1) share = -box.top / (box.height - window.innerHeight);
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (section.offsetHeight === height) return;
    height = section.offsetHeight;
    if (share <= 0 || share >= 1) return;
    const top = section.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + share * (height - window.innerHeight), behavior: 'instant' });
  });
}
