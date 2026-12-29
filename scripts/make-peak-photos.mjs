// Фото вершин, озер і водоспадів для 3D-карти регіонів: node scripts/make-peak-photos.mjs <тека для оригіналів>. Потрібен ffmpeg.
// Усі знімки з Wikimedia Commons, підписані авторами саме як ця гора чи озеро. Автори й ліцензії записуються в peak-photos.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PHOTOS = {
  hoverla: 'Говерла 2015.JPG', petros: 'Гора-петрос-з-яблуниці.jpg', 'pip-ivan': 'Стара обсерваторія Білий слон на горі Піп Іван Чорногорський.jpg',
  brebeneskul: 'Озеро та гора Бребенескул.jpg', nesamovyte: 'Озеро Несамовите, вечоріє.jpg', 'brebeneskul-lake': 'Високогірне озеро Бребенескул.jpg', maricheika: 'Озеро Марічейка серед лісу.jpg',
  blyznytsia: 'Близниця.jpg', apshynets: 'Озеро Апшинець з кристально чистою водою.jpg', vorozheska: 'Ворожеське озеро.jpg', hereshaska: 'Озеро Герешаска (Догяска) на Свидовці.jpg', stih: 'Svidovec2.JPG', unhariaska: 'Unhariaska-1.jpg', tataruka: 'Tataruka-1.jpg', troiaska: 'Troyaska 2014 (1).jpg', dohiaska: 'Dohiaska (hora)-1.jpg', kotel: 'Великий котел.jpg', trufanets: 'Водоспад Труфанець 204.JPG',
  stii: 'Гора Стій у жовтні.jpg', velverkh: 'Гора Великий Верх.jpg', hymba: 'Гора Гимба на світанку.jpg', plai: 'Вид на Плай з метеостанцією та Великий Верх (задній план).jpg', temnatyk: '21-215-5001 Temnatyk Reserve RB.jpg', shypit: 'Водоспад шипіт.jpg',
  parashka: 'Гора Парашка.jpg', kamianka: 'Водоспад "Кам\'янка" 2017.jpg', zelemin: 'Zelemin Lviv-35.JPG', hurkalo: 'Gurkalo.JPG',
  syvulia: 'Велика Сивуля.JPG', synevyr: 'Ранкові промені на Синевирі.jpg', grofa: 'Grofa 01.jpg', popadia: 'Popadia 01.jpg', strymba: 'Вечірня Стримба.JPG', ihrovets: 'Igrovets.jpg', moloda: 'M Moloda RB.jpg',
};
const cache = process.argv[2];
if (!cache) throw new Error('Вкажи теку, куди складати оригінали');
mkdirSync(cache, { recursive: true });
const out = fileURLToPath(new URL('../assets/regions-map/', import.meta.url));
const headers = { 'user-agent': 'photo-resizer/1.0' };
const strip = (html = '') => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '1280', titles: Object.values(PHOTOS).map((name) => `File:${name}`).join('|') });
const response = await fetch(`https://commons.wikimedia.org/w/api.php?${query}`, { headers });
if (!response.ok) throw new Error(`Commons відповів ${response.status}, спробуй за кілька хвилин`);
const pages = new Map((await response.json()).query.pages.map((page) => [page.title.slice('File:'.length), page.imageinfo?.[0]]));
const credits = {};
for (const [id, name] of Object.entries(PHOTOS)) {
  const info = pages.get(name);
  if (!info) { console.log(`немає на Commons: ${name}`); continue; }
  const file = `${cache}/${id}.jpg`;
  if (!existsSync(file)) {
    const image = await fetch(info.thumburl || info.url, { headers });
    if (!image.ok) { console.log(`${id}: ${image.status}`); continue; }
    writeFileSync(file, Buffer.from(await image.arrayBuffer()));
    await new Promise((done) => { setTimeout(done, 900); });
  }
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', "crop='min(iw,ih*4/3)':'min(ih,iw*3/4)',scale=640:480", '-quality', '74', `${out}peak-${id}.webp`]);
  if (ff.status) throw new Error(String(ff.stderr));
  const about = info.extmetadata || {};
  credits[id] = { file: name, author: strip(about.Artist?.value), license: strip(about.LicenseShortName?.value) };
}
writeFileSync(`${out}peak-photos.json`, `${JSON.stringify(credits, null, 1)}\n`);
console.log(`готово: ${Object.keys(credits).length} з ${Object.keys(PHOTOS).length}`);
