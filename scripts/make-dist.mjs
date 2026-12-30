// Складає теку _site — тільки те, що потрібно браузеру (без node_modules, тестів і вихідних сторінок).
// Запуск: npm run dist (після npm run build).
import { cpSync, rmSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildCsp } from './csp.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '_site');

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
// Браузер тримає css/main.css 7 днів (HEADERS нижче), тож адреса містить хеш вмісту: нові стилі — нова адреса.
const CSS_LINK = 'href="css/main.css"';
const cssHash = createHash('sha256').update(readFileSync(join(root, 'css/main.css'))).digest('hex').slice(0, 8);
const pages = [];
const files = [];
for (const file of readdirSync(root).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(join(root, file), 'utf8');
  if (!html.includes(CSS_LINK)) throw new Error(`${file}: немає ${CSS_LINK} — стилі лишилися б у кеші`);
  pages.push(html);
  files.push([file, html.replace(CSS_LINK, `href="css/main.css?v=${cssHash}"`)]);
}
const csp = buildCsp(pages);
// GitHub Pages не читає _headers, тож у його копії (зі своєю SITE_URL) CSP стоїть у самій сторінці.
// frame-ancestors у <meta> браузер не приймає.
const cspMeta = process.env.SITE_URL ? `\n  <meta http-equiv="Content-Security-Policy" content="${csp.replace(/; frame-ancestors [^;]+/, '')}">` : '';
for (const [file, html] of files) writeFileSync(join(out, file), html.replace('<meta charset="utf-8">', (charset) => charset + cspMeta));
// Заголовки відповідей: Cloudflare Pages (і Netlify) читає їх із файлу _headers. Хеші скриптів у CSP рахуються на кожній збірці
const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Content-Security-Policy: ${csp}

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/css/*
  Cache-Control: public, max-age=604800
`;
if (HEADERS.split('\n').some((line) => line.length > 2000)) throw new Error('_headers: Cloudflare приймає рядки до 2000 символів');
writeFileSync(join(out, '_headers'), HEADERS);
// Для пошуку: усі сторінки, крім позначених noindex. Адреси — ті самі, що в canonical
const urls = pages.filter((html) => !html.includes('<meta name="robots"')).map((html) => html.match(/rel="canonical" href="([^"]+)"/)[1]);
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${url}</loc></url>\n`).join('')}</urlset>\n`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${new URL('sitemap.xml', urls[0])}\n`);
for (const dir of ['css', 'assets', 'data', 'src/js']) cpSync(join(root, dir), join(out, dir), { recursive: true });
cpSync(join(root, 'favicon.ico'), join(out, 'favicon.ico')); // браузери самі запитують /favicon.ico — без нього в консолі 404
console.log('✓ _site готова');
