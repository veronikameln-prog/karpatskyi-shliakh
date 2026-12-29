// Робить чіткі копії фото з оригіналів Wikimedia Commons: assets/img/photos/<назва>-<800|1280|1920|2560>.webp.
// Браузер сам бере копію під свій екран (setPhoto у src/js/data.js, withSrcset у build-html.mjs).
// Запуск вручну, коли додаєш чи міняєш фото: node scripts/make-photos.mjs <тека для оригіналів> [назва …]. Потрібен ffmpeg.
// Автори й ліцензії — docs/06-photo-credits.md і README.md; нове фото треба дописати й туди.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '../assets/img/photos');
// Ширина: якість. Що більша копія, то дрібніші її точки на екрані, тож сильніше стиснення непомітне
const SIZES = { 800: 76, 1280: 66, 1920: 72, 2560: 66 };
// Назва на сайті: [файл на Commons, пропорції кадру (без них — увесь кадр)]
const PHOTOS = {
  'region-chornohora': ['Говерла та Чорногора.jpg', 4 / 3],
  'region-gorgany': ['Gorgany IF-1.JPG', 4 / 3],
  'region-svydovets': ['Озеро Ворожеське та сніжники.jpg', 4 / 3],
  'region-borzhava': ['Polonina Borzhava (Ukraine).jpg', 4 / 3],
  'region-beskydy': ['Сколівські Бескиди, вид з Парашки.jpg', 4 / 3],
  'how-regions': ['Чорногорський хребет. Карпати. Панорама.jpg', 16 / 9],
  'how-group': ['Восхождение на Говерлу (30.09.2021).jpg', 16 / 9],
  'how-camp': ['Ранок під г.Піп-Іван.jpg', 16 / 9],
  'about-camp': ['Ранок під г.Піп-Іван.jpg'],
  'hero-regions': ['Панорама Чорногірського хребта зі схилів села Дземброня.jpg'],
  'hero-sunrise': ['Світанок на полонині Смотрич. Схили Чорногірського хребта.jpg'],
  'hero-tips': ['Goverla 05.jpg'],
  'see-sign': ['Goverla 05.jpg'],
  'see-forest': ['Trail to Hoverla 11.jpg'],
  'see-meadow': ['Trail to Hoverla 19.jpg'],
  'see-summit': ['Summit of Hoverla 04.jpg'],
  'alt-forest': ['Trail to Hoverla 17.jpg'],
  'route-hoverla': ['Говерла з Кузьмещика.jpg', 16 / 9],
  'route-synevyr': ['Ранкові промені на Синевирі.jpg', 16 / 9],
  'route-pip-ivan': ['Стара обсерваторія Білий слон на горі Піп Іван Чорногорський.jpg', 16 / 9],
  'route-chornohora-traverse': ['Панорама Несамовитого та Туркула.jpg', 900 / 555],
  'route-syvulia': ['Сивуля Горгани 01.jpg'],
  'route-khomiak': ["Вершина гори Хом'як (вигляд з хребта Синяк).JPG"],
  'route-gereshaska': ['Озеро Герешаска (Догяска) на Свидовці.jpg'],
  'route-svydovets-traverse': ['Вид на гору Близниця.jpg'],
  'route-stii': ['Гора Стій у жовтні.jpg'],
  'route-parashka': ['Гора Парашка.jpg'],
  'route-kamianka': ['Водоспад "Кам\'янка" 2017.jpg'],
  'route-borzhava-traverse': ['Перед г. Великий Верх.jpg'],
};

const [cache, ...only] = process.argv.slice(2);
if (!cache) throw new Error('Вкажи теку, куди складати оригінали');
mkdirSync(cache, { recursive: true });
const headers = { 'user-agent': 'photo-resizer/1.0' };

const names = only.length ? only : Object.keys(PHOTOS);
const fileOf = (title) => join(cache, title.replaceAll(/["/:]/g, ''));
const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

// Commons обмежує часті запити: адреси всіх кадрів (3840 px або менший оригінал) беремо одним, а файли — по черзі з паузою
const missing = [...new Set(names.map((name) => PHOTOS[name][0]))].filter((title) => !existsSync(fileOf(title)));
if (missing.length) {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: '3840', titles: missing.map((title) => `File:${title}`).join('|') });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${query}`, { headers });
  if (!response.ok) throw new Error(`Commons відповів ${response.status}, спробуй за кілька хвилин`);
  for (const { title, imageinfo } of (await response.json()).query.pages) {
    if (!imageinfo) throw new Error(`Немає на Commons: ${title}`);
    const [info] = imageinfo;
    await pause(3);
    const file = await fetch(info.width > 3840 ? info.thumburl : info.url, { headers });
    if (!file.ok) throw new Error(`${title}: ${file.status}, спробуй за кілька хвилин`);
    writeFileSync(fileOf(title.slice('File:'.length)), Buffer.from(await file.arrayBuffer()));
    console.log(`↓ ${title}`);
  }
}

for (const name of names) {
  const [title, ratio] = PHOTOS[name];
  const crop = ratio ? `crop='min(iw,ih*${ratio})':'min(ih,iw/${ratio})',` : '';
  // Легке підсилення різкості повертає деталі, які гасить зменшення; менший за потрібне оригінал не розтягуємо
  const chain = (width) => `${crop}scale='min(${width},iw)':-2:flags=lanczos,unsharp=3:3:0.4:3:3:0`;
  const args = ['-v', 'error', '-y', '-i', fileOf(title)];
  Object.entries(SIZES).forEach(([width, quality]) => args.push('-map', '0:v:0', '-vf', chain(width), '-frames:v', '1', '-c:v', 'libwebp', '-preset', 'photo', '-quality', String(quality), '-compression_level', '6', '-map_metadata', '-1', join(out, `${name}-${width}.webp`)));
  const { status, stderr } = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (status) throw new Error(`${name}: ${stderr}`);
  console.log(`✓ ${name}`);
}
