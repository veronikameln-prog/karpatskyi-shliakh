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
// Браузер тримає css/main.css 7 днів (netlify.toml), тож адреса містить хеш вмісту: нові стилі — нова адреса.
const CSS_LINK = 'href="css/main.css"';
const cssHash = createHash('sha256').update(readFileSync(join(root, 'css/main.css'))).digest('hex').slice(0, 8);
const pages = [];
for (const file of readdirSync(root).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(join(root, file), 'utf8');
  if (!html.includes(CSS_LINK)) throw new Error(`${file}: немає ${CSS_LINK} — стилі лишилися б у кеші`);
  pages.push(html);
  writeFileSync(join(out, file), html.replace(CSS_LINK, `href="css/main.css?v=${cssHash}"`));
}
// Netlify бере звідси заголовки разом із netlify.toml; хеші скриптів рахуються на кожній збірці
writeFileSync(join(out, '_headers'), `/*\n  Content-Security-Policy: ${buildCsp(pages)}\n`);
// Для пошуку: усі сторінки, крім позначених noindex. Адреси — ті самі, що в canonical
const urls = pages.filter((html) => !html.includes('<meta name="robots"')).map((html) => html.match(/rel="canonical" href="([^"]+)"/)[1]);
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${url}</loc></url>\n`).join('')}</urlset>\n`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', urls[0])}\n`);
for (const dir of ['css', 'assets', 'data', 'src/js']) cpSync(join(root, dir), join(out, dir), { recursive: true });
cpSync(join(root, 'netlify.toml'), join(out, 'netlify.toml'));
cpSync(join(root, 'favicon.ico'), join(out, 'favicon.ico')); // браузери самі запитують /favicon.ico — без нього в консолі 404
console.log('✓ _site готова');
