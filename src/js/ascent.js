// Головна, підйом на Говерлу: прокрутка секції керує висотоміром, текстами й 3D-сценою.
// Без відеокарти підйом іде на фото замість 3D; без JS або з «менше руху» секція — фото й чотири пояси списком.
import { altitudeAt, climbAt, panelAt, progressForPanel } from './ascent-path.js';
import { hasFastWebGL } from './webgl.js';

export function initAscent() {
  const section = document.querySelector('[data-ascent]');
  if (!section || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = section.querySelector('[data-ascent-canvas]');
  const panels = [...section.querySelectorAll('[data-ascent-panel]')];
  const marks = [...section.querySelectorAll('[data-ascent-go]')];
  const height = section.querySelector('[data-ascent-height]');
  section.classList.add('is-live');

  const progress = () => {
    const box = section.getBoundingClientRect();
    return Math.min(1, Math.max(0, -box.top / (box.height - window.innerHeight)));
  };

  let active = -1;
  function showText(value) {
    const climb = climbAt(value);
    height.textContent = String(altitudeAt(climb));
    section.style.setProperty('--climb', climb.toFixed(4));
    const index = panelAt(climb);
    if (index === active) return;
    active = index;
    panels.forEach((panel, i) => panel.classList.toggle('is-active', i === index));
    marks.forEach((mark) => {
      if (Number(mark.dataset.ascentGo) === index) mark.setAttribute('aria-current', 'step');
      else mark.removeAttribute('aria-current');
    });
  }

  marks.forEach((mark) => mark.addEventListener('click', () => {
    const top = section.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + progressForPanel(Number(mark.dataset.ascentGo)) * (section.offsetHeight - window.innerHeight), behavior: 'smooth' });
  }));
  window.addEventListener('scroll', () => showText(progress()), { passive: true });
  window.addEventListener('resize', () => showText(progress()));
  showText(progress());

  if (hasFastWebGL()) startScene(section, canvas, progress);
}

async function startScene(section, canvas, progress) {
  let scene;
  try {
    const { createScene } = await import('./ascent-scene.js');
    scene = await createScene(canvas, { small: window.matchMedia('(max-width: 767px)').matches });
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

  let eased = progress();
  let frame = 0;
  let last = 0;
  function draw(now) {
    const step = Math.min(0.1, (now - last) / 1000);
    last = now;
    eased += (progress() - eased) * (1 - Math.exp(-step * 6)); // камера плавно наздоганяє прокрутку
    scene.render(climbAt(eased), Math.min(1, eased / 0.1), now / 1000);
    section.classList.add('has-scene');
    frame = requestAnimationFrame(draw);
  }
  // Поза екраном сцена не малюється — батарея й процесор відпочивають
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }).observe(section);
  canvas.addEventListener('webglcontextlost', () => section.classList.remove('has-scene'));
}
