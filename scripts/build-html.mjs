// Збирає сторінки сайту: src/pages/*.html + спільні шапка, футер і <head> із src/partials.
// Запуск: npm run build:html (входить у npm run build).
//
// Кожна сторінка починається з блоку налаштувань:
// <!--
// title: Заголовок вкладки
// description: Опис для пошуку й Open Graph
// nav: routes            (який пункт меню підсвітити; 404 — без пункту)
// libs: leaflet          (бібліотеки з CDN)
// script: routes.js      (модуль сторінки з src/js)
// robots: noindex        (не показувати в пошуку; make-dist не додає таку сторінку в sitemap.xml)
// -->
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { places } from './climb-list.mjs';
import { distanceKm } from './osm-trails.mjs';
import { climbPanels } from './climb-panels.mjs';
import { dayPlan } from './day-plan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Копія на GitHub Pages збирається зі своєю адресою (SITE_URL у .github/workflows/deploy.yml); без косої риски в кінці.
const SITE_URL = process.env.SITE_URL || 'https://karpatskyi-shliakh.pages.dev';
// Google Analytics 4 — тег Google з analytics.google.com (Адміністратор → Потоки даних → Сайт → Налаштувати тег).
// Підходить і контейнер тегу Google (GTM-…), і ідентифікатор показника (G-…).
// Змінна середовища GA_ID (на Cloudflare — Settings → Variables and Secrets) має перевагу; '' — без лічильника.
const GA_ID = process.env.GA_ID ?? 'GTM-5R2XLRNB';

// Тег Google. На localhost не завантажується, щоб перегляди під час розробки не псували статистику.
function analyticsTag() {
  const match = /^(GTM|GT|G)-[A-Z0-9]+$/.exec(GA_ID);
  if (!match) return '';
  const lib = match[1] === 'GTM' ? 'gtm.js' : 'gtag/js';
  const config = match[1] === 'GTM' ? '' : `\n      gtag('config', '${GA_ID}');`;
  return `  <script>
    if (!/^(localhost|127\\.0\\.0\\.1)$/.test(location.hostname)) {
      // Лічильник вантажиться лише після згоди (банер і вибір — src/js/consent.js)
      // і вже після відмальовки сторінки, щоб не гальмувати перший екран.
      // Події (gtag) до того часу збираються в dataLayer: без згоди вони нікуди не йдуть.
      window.loadAnalytics = function () {
        window.loadAnalytics = function () {};
        var gtagScript = document.createElement('script');
        gtagScript.async = true;
        gtagScript.src = 'https://www.googletagmanager.com/${lib}?id=${GA_ID}';
        document.head.appendChild(gtagScript);
      };
      try {
        if (localStorage.getItem('ks-analytics') === 'yes') {
          addEventListener('load', function () { setTimeout(function () { loadAnalytics(); }, 1500); });
        }
      } catch (e) {}
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { dataLayer.push(arguments); };
      gtag('js', new Date());${config}
    }
  </script>
`;
}

const CDN = {
  leaflet: {
    css: ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'],
    // integrity: якщо файл на CDN підмінять, браузер його не виконає
    js: [{ src: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', integrity: 'sha512-puJW3E/qXDqYp9IfhAI54BJEaWIfloJ7JWs7OeD5i6ruC9JZL1gERT1wjtwXFlh7CjE7ZJ+/vcRZRkIYIb6p4g==' }],
  },
};

const read = (path) => readFileSync(join(root, path), 'utf8');
const logo = read('src/partials/logo.html').trim();
const partials = {
  head: read('src/partials/head.html'),
  header: read('src/partials/header.html').replaceAll('{{logo}}', logo),
  footer: read('src/partials/footer.html').replaceAll('{{logo}}', logo),
};

function parsePage(source) {
  const match = source.match(/^<!--([\s\S]*?)-->\s*/);
  if (!match) throw new Error('Немає блоку налаштувань на початку сторінки');
  const meta = {};
  for (const line of match[1].split('\n')) {
    const [key, ...rest] = line.split(':');
    if (key.trim() && rest.length) meta[key.trim()] = rest.join(':').trim();
  }
  return { meta, body: source.slice(match[0].length) };
}

const escapeAttr = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

// Фото беруть копію під розмір екрана (800–2560 px, scripts/make-photos.mjs). Додається до кожного <img> з assets/img/photos,
// якщо копії існують і srcset ще не задано вручну.
function withSrcset(html) {
  return html.replace(/<img\b([^>]*?)\ssrc="(assets\/img\/photos\/([^"]+?)\.(?:jpe?g|webp))"([^>]*)>/g, (tag, before, src, name, after) => {
    if (/\ssrcset=/.test(tag)) return tag;
    const copy = (width) => `assets/img/photos/${name}-${width}.webp`;
    if (!existsSync(join(root, copy(800)))) return tag;
    const srcset = [800, 1280, 1920, 2560].map((width) => `${copy(width)} ${width}w`).join(', ');
    // На високому екрані фото ширше за рамку (object-fit: cover), тому просимо більшу копію
    const sizes = /\ssizes=/.test(tag) ? '' : ' sizes="(max-aspect-ratio: 1) 150vw, 100vw"';
    return `<img${before} src="${src}" srcset="${srcset}"${sizes}${after}>`;
  });
}

// Сторінка маршруту: з одного шаблону route.html — окремий файл route-<id>.html для кожного маршруту з data.json.
// Назва, опис і фото вже в розмітці: їх бачать пошук і месенджери, а фото вантажиться, не чекаючи route.js.
const catalog = JSON.parse(read('data/data.json').replaceAll('—', '–')) /* коротке тире, як shortDash у src/js/api.js */;
const escapeText = (s) => escapeAttr(s).replaceAll('<', '&lt;');

/** Перший кадр 3D-сцени (scripts/make-posters.mjs): стоїть, доки вантажиться сама сцена, тож картинка не змінюється.
    Чотири варіанти — широкий і високий екран, день і ніч; CSS показує один, решту браузер не вантажить (lazy + display: none). */
const POSTERS = ['wide-day', 'wide-night', 'tall-day', 'tall-night'];
function posterUrl(name, kind) {
  const path = `assets/img/posters/${name}-${kind}.webp`;
  // assets кешується на рік: інший вміст — інша адреса
  return `${path}?v=${createHash('sha256').update(readFileSync(join(root, path))).digest('hex').slice(0, 8)}`;
}
function posters(name) {
  return POSTERS.map((kind) => `<img src="${posterUrl(name, kind)}" alt="" loading="lazy" class="ascent-poster is-${kind}">`).join('\n        ');
}

/** Структуровані дані schema.org: Google показує за ними назву сайту й шлях до сторінки замість адреси. */
const jsonLd = (data) => `  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replaceAll('<', '\\u003c')}</script>\n`;
const SITE_LD = jsonLd({ '@type': 'WebSite', name: 'Карпатський шлях', url: `${SITE_URL}/`, inLanguage: ['uk', 'en', 'pl'] });
const routeLd = (route) => jsonLd({
  '@type': 'BreadcrumbList',
  itemListElement: [['Маршрути', 'routes'], [route.name, `route-${route.id}`]]
    .map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE_URL}/${path}` })),
});

/** Панелі й шкала 3D-підйому: зупинки маршруту — звичайний HTML, видно й без JS. */
function climbHtml(route, climb = JSON.parse(read(`data/relief/climb-${route.id}.json`))) {
  const panels = climbPanels(route, climb);
  const items = panels.map(({ from, at, to, altitude, title, text }) => `<li class="ascent-panel" data-ascent-panel data-from="${from}"${at === undefined ? '' : ` data-at="${at}"`}${to ? ` data-to="${to}"` : ''}>
          <p class="ascent-kicker">${altitude} м</p>
          <h2 class="ascent-title">${escapeText(title)}</h2>
          <p class="ascent-text">${escapeText(text)}</p>
        </li>`);
  const buttons = panels.map(({ title }, i) => `<button type="button" data-ascent-go="${i + 1}">${escapeText(title)}</button>`).reverse();
  return {
    profile: climb.profile.join(' '),
    panels: items.join('\n        '),
    rail: `<p class="ascent-meter" aria-hidden="true"><span data-ascent-height>${climb.profile[0]}</span><small>м</small></p>
      <nav class="ascent-rail" aria-label="Зупинки маршруту">
        ${buttons.join('\n        ')}
      </nav>`,
  };
}

/** «Як мине похід»: картки з годинами, окремий рядок на кожен день. */
function dayHtml(route) {
  const plan = dayPlan(route, JSON.parse(read(`data/relief/climb-${route.id}.json`)));
  const row = (items) => `<ol class="day-row m-rail">
          ${items.map(({ time, title, altitude, photo }, i) => `<li class="day-stop" style="--i:${i}">
            <img src="${photo}" alt="" width="800" height="1000" loading="lazy" decoding="async" sizes="(min-width: 48em) 34rem, 120vw">
            <time datetime="${time}">${time}</time>
            <p class="day-place">${escapeText(title)}</p>${altitude ? `
            <p class="day-height">${altitude} м</p>` : ''}
          </li>`).join('\n          ')}
        </ol>`;
  return plan.map((items, i) => (plan.length > 1 ? `<h3 class="day-name">День ${i + 1}</h3>
        ` : '') + row(items)).join('\n        ');
}

function routePage(template, route) {
  const climb = climbHtml(route);
  const region = catalog.regions.find((r) => r.id === route.region);
  const hero = route.hero || route.image;
  return {
    file: `route-${route.id}.html`,
    poster: route.id,
    ld: routeLd(route),
    meta: { ...template.meta, title: `${route.name} – маршрут | Карпатський шлях`, description: route.description, image: hero, robots: '' },
    body: fill(template.body, {
      routeId: route.id,
      routeRegion: region.name,
      routeRegionId: region.id,
      routeName: route.name,
      routeSubtitle: route.subtitle || `${region.name} · ${route.highlights[0]}`,
      routeDescription: route.description,
      routeRedirect: '',
      routeProfile: climb.profile,
    }).replace('{{routePosters}}', () => posters(route.id)).replace('{{routePanels}}', () => climb.panels).replace('{{routeRail}}', () => climb.rail).replace('{{routeDay}}', () => dayHtml(route)),
  };
}

/** Скільки метрів угору набирається: дрібне тремтіння даних висот (до 10 м) не рахуємо. */
function climbGain(profile) {
  let gain = 0;
  let turn = profile[0];
  for (const h of profile) {
    if (h > turn + 10) { gain += h - turn; turn = h; } else if (h < turn) turn = h;
  }
  return Math.round(gain / 10) * 10;
}

/** Сторінка вершини, озера чи водоспаду з 3D-карти регіонів: такий самий підйом, як у маршруту, і коротка довідка. */
function placePage(template, place) {
  const climb = JSON.parse(read(`data/relief/climb-${place.id}.json`));
  const km = (n) => String(n).replace('.', ',');
  const { profile, panels, rail } = climbHtml(place, climb);
  const region = catalog.regions.find((r) => r.id === place.region);
  // Маршрути, чия стежка проходить не далі як за 600 м
  const near = catalog.routes.filter(({ id }) => JSON.parse(read(`data/relief/${id}.json`)).parts.some(({ line }) => line.some((point) => distanceKm(point, place.at) < 0.6)));
  return {
    file: `${place.id}.html`,
    poster: place.id,
    meta: { ...template.meta, title: `${place.name} – підйом стежкою | Карпатський шлях`, description: `${place.text} Стежка ${km(climb.lengthKm)} км, старт – ${place.start}.`, image: `assets/regions-map/peak-${place.photo}.webp` },
    body: fill(template.body, {
      placeId: place.id, placeName: place.name, placeText: place.text, placePhoto: place.photo, placeStart: place.start, placeProfile: profile,
      placeRegion: region.name, placeRegionId: region.id,
      placeAltitude: climb.stops.find((stop) => stop.goal).altitude, placeKm: km(climb.lengthKm), placeGain: climbGain(climb.profile),
    }).replace('{{placePosters}}', () => posters(place.id)).replace('{{placePanels}}', () => panels).replace('{{placeRail}}', () => rail)
      .replace('{{placeRoutes}}', () => (near.length ? `<h3 class="mt-8 font-display text-lg text-heading">Маршрути поруч</h3>
        <ul class="mt-2">${near.map(({ id, name }) => `<li><a class="inline-block py-1 font-semibold text-accent underline underline-offset-4" href="route-${id}.html">${escapeText(name)}</a></li>`).join('')}</ul>` : '')),
  };
}

// Стара адреса route.html?id=… (збережені посилання) веде на сторінку маршруту; невідомий id — «Маршрут не знайдено»
function oldRoutePage(template) {
  return {
    file: 'route.html',
    meta: template.meta,
    body: fill(template.body, {
      routeId: '',
      routeRegion: 'Регіон',
      routeRegionId: '',
      routeName: 'Маршрут',
      routeSubtitle: '',
      routeDescription: '',
      routeProfile: '',
      routePanels: '',
      routeRail: '',
      routeDay: '',
      routePosters: '',
    }).replace('{{routeRedirect}}', `<style>@view-transition { navigation: none; }</style><!-- перехід без анімації: сторінку ще не намальовано -->
    <script>
      (function () {
        var id = new URLSearchParams(location.search).get('id') || 'hoverla';
        if (${JSON.stringify(catalog.routes.map((r) => r.id))}.indexOf(id) !== -1) location.replace('route-' + id + '.html' + location.hash);
      })();
    </script>`),
  };
}

const fill = (html, values) => Object.entries(values).reduce((out, [key, value]) => out.replaceAll(`{{${key}}}`, () => escapeText(String(value))), html);

const pages = readdirSync(join(root, 'src/pages')).filter((f) => f.endsWith('.html')).flatMap((file) => {
  const page = parsePage(read(`src/pages/${file}`));
  if (file === 'place.html') return places.map((place) => placePage(page, place));
  if (file !== 'route.html') return [{ file, ...page, poster: file === 'index.html' ? 'home' : '', ld: file === 'index.html' ? SITE_LD : '', body: page.body.replace('{{posters:home}}', () => posters('home'))
    .replace('{{routeLinks}}', () => catalog.routes.map(({ id, name }) => `<li><a class="inline-block py-1 font-semibold text-accent underline" href="route-${id}.html">${escapeText(name)}</a></li>`).join('')) }];
  return [oldRoutePage(page), ...catalog.routes.map((route) => routePage(page, route))];
});
/** Заглушки сторінок, які ще доробляємо: видно їх, доки <html> має клас soon (head.html). Готову сторінку прибери звідси. */
const SOON = {
  'routes.html': ['Маршрути', 'Збираємо каталог маршрутів: від прогулянки до озера до триденного траверсу хребтом.'],
  'regions.html': ['Регіони', 'Готуємо розповідь про п\'ять масивів Карпат. Їхню 3D-карту вже можна роздивитися на головній.'],
  'planner.html': ['Конструктор походу', 'Незабаром тут можна буде скласти план походу на кожен день: стежка, вода, їжа й речі.'],
  'tips.html': ['Поради', 'Пишемо поради для першого походу: що взяти, як одягнутися й коли повертати назад.'],
  'about.html': ['Про нас', 'Скоро розкажемо, хто робить «Карпатський шлях» і навіщо.'],
  'account.html': ['Особистий кабінет', 'Готуємо місце, де зберігатимуться твої походи.'],
};
const soonStub = ([title, text]) => `<section class="cta-band page-soon soon-only">
    <img src="assets/img/photos/hero-sunrise.webp" alt="" width="1920" height="1280" class="cta-photo">
    <div class="container-site relative py-16 text-center">
      <span class="cta-pill">Скоро на сайті</span>
      <h1 class="mt-6 text-4xl !text-white md:text-6xl">${title}</h1>
      <p class="mx-auto mt-4 max-w-xl text-lg text-white/85">${text}</p>
      <a href="index.html" class="btn-outline-light mt-8">На головну</a>
    </div>
  </section>`;

for (const page of pages) {
  const { file, meta } = page;
  const body = SOON[file] ? page.body.replace(/<main\b([^>]*)>/, '<main$1 data-soon>').replace('</main>', () => `  ${soonStub(SOON[file])}\n</main>`) : page.body;
  const libs = (meta.libs || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const lib of libs) if (!CDN[lib]) throw new Error(`${file}: невідома бібліотека ${lib}`);

  // CSS бібліотек (карта, слайдер) не блокує першу відмальовку: вони все одно оживають лише після свого JS
  const libsCss = libs.flatMap((l) => CDN[l].css || [])
    .map((href) => `  <link rel="preload" as="style" href="${href}" onload="this.onload=null;this.rel='stylesheet'">\n  <noscript><link rel="stylesheet" href="${href}"></noscript>\n`)
    .join('');
  const libsJs = libs.flatMap((l) => CDN[l].js || []).map(({ src, integrity }) => `  <script src="${src}" integrity="${integrity}" crossorigin="anonymous" defer></script>\n`).join('');
  const pageScript = meta.script ? `  <script type="module" src="src/js/${meta.script}"></script>\n` : '';

  const head = partials.head
    .replaceAll('{{title}}', escapeAttr(meta.title))
    .replaceAll('{{description}}', escapeAttr(meta.description))
    .replaceAll('{{siteUrl}}', SITE_URL)
    .replace('{{poster}}', () => (page.poster ? `  <meta name="ks-poster" content="${POSTERS.map((kind) => posterUrl(page.poster, kind)).join(' ')}">\n` : ''))
    .replace('{{ld}}', () => page.ld || '')
    .replace('{{robots}}', meta.robots ? `  <meta name="robots" content="${meta.robots}">\n` : '')
    .replace('{{ogImage}}', meta.image
      ? `  <meta property="og:image" content="${SITE_URL}/${meta.image}">`
      : `  <meta property="og:image" content="${SITE_URL}/assets/img/og-image.jpg">\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">`)
    // Хостинг віддає сторінки без .html (і переводить туди з .html), тож основна адреса — теж без нього
    .replaceAll('{{file}}', file === 'index.html' ? '' : file.replace(/\.html$/, ''))
    .replace('{{libsCss}}', libsCss + analyticsTag())
    // 404 віддається з будь-якої адреси (/a/b/c), тому відносні шляхи рахуємо від кореня сайту
    .replace('<meta charset="utf-8">', meta.base ? `<meta charset="utf-8">
  <base href="${new URL(`${SITE_URL}/`).pathname}">` : '<meta charset="utf-8">');

  // Активний пункт меню
  const header = partials.header
    .replaceAll(`data-nav="${meta.nav}"`, 'aria-current="page"')
    .replace(/ data-nav="[^"]*"/g, '');

  const html = withSrcset(`${head}${header}\n${body.trimEnd()}\n\n${partials.footer}\n${libsJs}  <script type="module" src="src/js/site.js"></script>\n${pageScript}</body>\n</html>\n`);
  writeFileSync(join(root, file), html);
  console.log(`✓ ${file}`);
}

// Розклад кожного маршруту для конструктора походу (src/js/planner.js) — той самий, що на сторінці маршруту
const dayPlans = Object.fromEntries(catalog.routes.map((route) => [
  route.id,
  dayPlan(route, JSON.parse(read(`data/relief/climb-${route.id}.json`)))
    .map((items) => items.map(({ time, title, altitude }) => ({ time, title, altitude }))),
]));
writeFileSync(join(root, 'data/day-plans.json'), `${JSON.stringify(dayPlans)}\n`);
