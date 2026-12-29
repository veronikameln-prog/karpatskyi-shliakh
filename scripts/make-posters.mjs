// Знімає перший кадр 3D-сцени для головної й кожного маршруту: assets/img/posters/<назва>-<wide|tall>-<day|night>.webp.
// Запуск вручну після зміни сцени чи рельєфу: npm run dev у сусідньому вікні, потім node scripts/make-posters.mjs [назва …]
// Потрібна відеокарта: без неї сцена не запускається. Після зйомки — npm run build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'assets/img/posters');
const { routes } = JSON.parse(readFileSync(join(root, 'data/data.json'), 'utf8'));
const names = process.argv.length > 2 ? process.argv.slice(2) : ['home', ...routes.map((route) => route.id)];
// Розмір екрана задає камеру: ширший за 1024 px — гора праворуч, вужчий за 768 px — телефон
const SHAPES = { wide: [1920, 864], tall: [760, 1040] };

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
for (const [shape, [width, height]] of Object.entries(SHAPES)) {
  const page = await browser.newPage({ viewport: { width, height } });
  for (const name of names) {
    await page.goto('http://localhost:5173/privacy.html', { waitUntil: 'domcontentloaded' }); // легка сторінка без власної сцени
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
