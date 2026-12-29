// Підйом стежкою (Говерла на головній і кожна сторінка маршруту): прокрутка секції керує висотоміром, текстами й 3D-сценою.
// Без відеокарти підйом іде на фото замість 3D; без JS або з «менше руху» секція — фото й чотири пояси списком.
import { PANELS, PROFILE, weatherAt, altitudeAt, climbAt, panelAt, progressForPanel } from './ascent-path.js';
import { keepPlace } from './keep-place.js';
import { hasFastWebGL } from './webgl.js';

export function initAscent() {
  const section = document.querySelector('[data-ascent]');
  if (!section || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = section.querySelector('[data-ascent-canvas]');
  const panels = [...section.querySelectorAll('[data-ascent-panel]')];
  const marks = [...section.querySelectorAll('[data-ascent-go]')];
  const height = section.querySelector('[data-ascent-height]');
  const gain = section.querySelector('[data-ascent-gain]');
  const weather = section.querySelector('[data-ascent-weather]');
  if (panels.length < 2) return; // route.html без маршруту
  // На сторінці маршруту відрізки й висоти записала збірка (scripts/climb-panels.mjs), на головній — ascent-path.js
  const id = section.dataset.ascent;
  const parts = id ? panels.map(({ dataset }) => ({ from: Number(dataset.from), at: dataset.at ? Number(dataset.at) : undefined, to: Number(dataset.to || 2) })) : PANELS;
  const profile = id ? section.dataset.ascentProfile.split(' ').map(Number) : PROFILE;
  if (id) section.style.setProperty('--ascent-length', `${100 + panels.length * 80}svh`);
  section.classList.add('is-live');
  // «Назад» і оновлення: браузер відновив місце ще на короткій сторінці без підйому, тож повертаємо його самі
  if (history.state?.scrollY) window.scrollTo({ top: history.state.scrollY, behavior: 'instant' });
  window.addEventListener('pagehide', () => history.replaceState({ ...history.state, scrollY: window.scrollY }, ''));

  keepPlace(section);

  const progress = () => {
    const box = section.getBoundingClientRect();
    return Math.min(1, Math.max(0, -box.top / (box.height - window.innerHeight)));
  };

  let active = -1;
  let sky = '';
  function showText(value) {
    const climb = climbAt(value);
    const altitude = altitudeAt(climb, profile);
    height.textContent = String(altitude);
    if (gain) {
      gain.textContent = String(altitude - profile[0]);
      const now = weatherAt(altitude);
      if (now !== sky) weather.textContent = now;
      sky = now;
    }
    section.style.setProperty('--climb', climb.toFixed(4));
    const index = panelAt(climb, parts);
    // Між далекими зупинками текст ховається, щоб не заступати краєвид
    const shown = climb > parts[index].to ? -1 : index;
    panels.forEach((panel, i) => panel.classList.toggle('is-active', i === shown));
    if (index === active) return;
    active = index;
    marks.forEach((mark) => {
      if (Number(mark.dataset.ascentGo) === index) mark.setAttribute('aria-current', 'step');
      else mark.removeAttribute('aria-current');
    });
  }

  marks.forEach((mark) => mark.addEventListener('click', () => {
    const top = section.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + progressForPanel(Number(mark.dataset.ascentGo), parts) * (section.offsetHeight - window.innerHeight), behavior: 'smooth' });
  }));
  window.addEventListener('scroll', () => showText(progress()), { passive: true });
  window.addEventListener('resize', () => showText(progress()));
  showText(progress());
  // Плавні переходи вмикаємо після першої розкладки, інакше зайві написи згасали б просто поверх заголовка
  section.getBoundingClientRect();
  section.classList.add('is-ready');

  if (hasFastWebGL()) startScene(section, canvas, progress, id);
}

async function startScene(section, canvas, progress, route) {
  let scene;
  try {
    const { createScene } = await import('./ascent-scene.js');
    const small = window.matchMedia('(max-width: 47.99em)').matches;
    const weak = navigator.hardwareConcurrency < 4 || navigator.deviceMemory < 4;
    scene = await createScene(canvas, { small, light: small || weak, route });
  } catch (error) {
    console.warn('3D-сцена не запустилася, лишаємо фото:', error);
    return;
  }
  const root = document.documentElement;
  const theme = () => scene.setNight(root.classList.contains('dark'));
  theme();
  new MutationObserver(theme).observe(root, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => scene.resize()).observe(canvas);
  scene.resize();

  // Читати розмітку в кожному кадрі дорого, тому місце прокрутки запам'ятовуємо
  let goal = progress();
  let moved = 0; // коли востаннє гортали
  const update = () => { goal = progress(); moved = performance.now(); };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  let eased = goal;
  let frame = 0;
  let last = 0;
  let seen = 0;
  let lost = canvas.getContext('webgl2')?.isContextLost() ?? false; // відеокарта забрала сцену (сон комп'ютера, брак пам'яті): до повернення стоїть фото
  let pace = 1 / 60; // згладжений час кадру
  let settled = 0; // коли востаннє міняли чіткість або сцена знову з'явилася на екрані
  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (lost) return;
    pace += (Math.min(0.1, (now - seen) / 1000) - pace) * 0.05;
    seen = now;
    if (pace > 1 / 45 && now - settled > 700) {
      const hard = pace > 1 / 30;
      const lighter = scene.lighten(hard);
      // Навіть найлегша сцена йде ривками: краще рівне гортання з фото, ніж 3D, що гальмує весь ноутбук
      if (!lighter && pace > 1 / 18 && now - settled > 3000) return giveUp();
      if (lighter) settled = now;
    }
    // Ніхто не гортає — хмари й прапор пливуть повільно, тож половини кадрів досить, а ноутбук не гріється
    if (now - moved > 1500 && Math.abs(goal - eased) < 0.001 && now - last < 30) return;
    const step = Math.min(0.1, (now - last) / 1000);
    last = now;
    eased += (goal - eased) * (1 - Math.exp(-step * 4.5)); // камера плавно наздоганяє прокрутку
    scene.render(climbAt(eased), Math.min(1, eased / 0.1), now / 1000);
    section.classList.add('has-scene');
  }
  // Поза екраном сцена не малюється — батарея й процесор відпочивають
  const onScreen = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    last = performance.now();
    seen = last;
    settled = last;
    pace = 1 / 60;
    frame = requestAnimationFrame(draw);
  });
  onScreen.observe(section);
  function giveUp() {
    cancelAnimationFrame(frame);
    onScreen.disconnect();
    section.classList.remove('has-scene');
  }
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    section.classList.remove('has-scene');
  });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; });
}
