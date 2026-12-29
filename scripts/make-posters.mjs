// Знімає перший кадр 3D-сцени для головної й кожного маршруту: assets/img/posters/<назва>-<wide|tall>-<day|night>.webp,
// а також 3D-табір футера (назва footer): camp-<day|night>.webp з прозорим небом.
// Запуск вручну після зміни сцени чи рельєфу: npm run dev у сусідньому вікні, потім node scripts/make-posters.mjs [назва …]
// Потрібна відеокарта: без неї сцена не запускається. Після зйомки — npm run build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = `http://localhost:${process.env.PORT || 5173}`; // інший порт, якщо 5173 зайнятий: PORT=5174
const out = join(root, 'assets/img/posters');
const { routes } = JSON.parse(readFileSync(join(root, 'data/data.json'), 'utf8'));
const names = process.argv.length > 2 ? process.argv.slice(2) : ['home', 'footer', ...routes.map((route) => route.id)];
// Розмір екрана задає камеру: ширший за 1024 px — гора праворуч, вужчий за 768 px — телефон
const SHAPES = { wide: [1920, 864], tall: [760, 1040] };

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
if (names.includes('footer')) {
  names.splice(names.indexOf('footer'), 1);
  const page = await browser.newPage({ viewport: { width: 2160, height: 600 } });
  await page.goto(`${site}/privacy.html`, { waitUntil: 'domcontentloaded' });
  const frames = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
    document.body.replaceChildren(canvas);
    const { createCamp } = await import('/src/js/footer-camp.js');
    const camp = createCamp(canvas);
    camp.resize();
    return ['day', 'night'].map((mood) => {
      document.documentElement.classList.toggle('dark', mood === 'night');
      camp.readSky();
      camp.setDarkness(mood === 'night' ? 1 : 0);
      camp.render(20, { x: 0, y: 0 });
      return [mood, canvas.toDataURL('image/webp', 0.86)];
    });
  });
  for (const [mood, url] of frames) writeFileSync(join(out, `camp-${mood}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  await page.close();
  console.log('✓ footer');
}
for (const [shape, [width, height]] of Object.entries(SHAPES)) {
  if (!names.length) break;
  const page = await browser.newPage({ viewport: { width, height } });
  for (const name of names) {
    await page.goto(`${site}/privacy.html`, { waitUntil: 'domcontentloaded' }); // легка сторінка без власної сцени
    const frames = await page.evaluate(async ({ route, small }) => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
      document.body.replaceChildren(canvas);
      const { createScene } = await import('/src/js/ascent-scene.js');
      const scene = await createScene(canvas, { small, route });
      scene.resize();
      return ['day', 'night'].map((mood) => {
        scene.setNight(mood === 'night');
        scene.render(0, 0, 1.5);
        return [mood, canvas.toDataURL('image/webp', 0.86)]; // одразу після render, поки кадр ще в буфері
      });
    }, { route: name === 'home' ? '' : name, small: shape === 'tall' });
    for (const [mood, url] of frames) {
      writeFileSync(join(out, `${name}-${shape}-${mood}.webp`), Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  await page.close();
  console.log(`✓ ${shape}: ${names.length}`);
}
await browser.close();
